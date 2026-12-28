import { distanceMeters } from "./geo";
import { isGenericPathName } from "./steps";
import type { MapboxRoute, Position, RouteMetrics, RouteRating } from "./types";

function snapCoord(value: number, precision: number) {
  return (Math.round(value / precision) * precision).toFixed(5);
}

export function segmentKey(
  a: Position,
  b: Position,
  precision = 0.0002 // ~20m
) {
  const aKey = `${snapCoord(a[0], precision)},${snapCoord(a[1], precision)}`;
  const bKey = `${snapCoord(b[0], precision)},${snapCoord(b[1], precision)}`;
  return aKey < bKey ? `${aKey}|${bKey}` : `${bKey}|${aKey}`;
}

function getRouteOverlapStats(route: MapboxRoute) {
  const coords = route.geometry?.coordinates ?? [];
  if (coords.length < 3) {
    return {
      penaltyKm: 0,
      repeatedRatio: 0,
      microSpurMeters: 0,
      tailSpurMeters: 0,
    };
  }

  const seenSegments = new Set<string>();
  const recentSegments: Array<{
    key: string;
    meters: number;
    cumMetersBefore: number;
  }> = [];
  let totalMeters = 0;
  let overlapMeters = 0;
  let localBacktrackMeters = 0;
  let repeatedRunMeters = 0;
  let shortRepeatedRunMeters = 0;
  let microSpurMeters = 0;
  let tailSpurMeters = 0;
  let repeatedRunStartMeters = 0;

  const flushRepeatedRun = () => {
    // Allow long out-and-back returns, but penalize short overlap bursts
    // that usually come from pointless little reversals.
    if (repeatedRunMeters > 0 && repeatedRunMeters < 180) {
      shortRepeatedRunMeters += repeatedRunMeters;
    }
    // Extra penalty for short overlap bursts near the end of the route,
    // which tend to be "just add a few meters" tails.
    const repeatedRunProgress = totalMeters > 0 ? repeatedRunStartMeters / totalMeters : 0;
    if (repeatedRunMeters > 0 && repeatedRunMeters < 260 && repeatedRunProgress >= 0.65) {
      tailSpurMeters += repeatedRunMeters;
    }
    repeatedRunMeters = 0;
    repeatedRunStartMeters = 0;
  };

  for (let i = 1; i < coords.length; i++) {
    const prev = coords[i - 1];
    const curr = coords[i];
    const segmentMeters = distanceMeters(prev, curr);
    if (segmentMeters < 5) continue;

    totalMeters += segmentMeters;
    const key = segmentKey(prev, curr);

    if (seenSegments.has(key)) {
      overlapMeters += segmentMeters;
      if (repeatedRunMeters === 0) {
        repeatedRunStartMeters = totalMeters - segmentMeters;
      }
      repeatedRunMeters += segmentMeters;

      // If a segment repeats very soon after it was first used, it's usually
      // a tiny out-and-back spur rather than a deliberate long return.
      const recentMatch = [...recentSegments].reverse().find((s) => s.key === key);
      if (recentMatch) {
        localBacktrackMeters += segmentMeters;

        const enclosedMeters = totalMeters - segmentMeters - recentMatch.cumMetersBefore;
        const isTinySpurSegment = segmentMeters <= 90;
        const isImmediateReversalArea = enclosedMeters <= 180;
        if (isTinySpurSegment && isImmediateReversalArea) {
          microSpurMeters += segmentMeters;
        }
      }
    } else {
      flushRepeatedRun();
      seenSegments.add(key);
    }

    recentSegments.push({
      key,
      meters: segmentMeters,
      cumMetersBefore: totalMeters - segmentMeters,
    });
    if (recentSegments.length > 14) {
      recentSegments.shift();
    }
  }

  flushRepeatedRun();

  if (totalMeters <= 0) {
    return {
      penaltyKm: 0,
      repeatedRatio: 0,
      microSpurMeters,
      tailSpurMeters,
    };
  }

  const overlapRatio = overlapMeters / totalMeters;
  const localBacktrackKm = localBacktrackMeters / 1000;
  const shortRepeatedRunKm = shortRepeatedRunMeters / 1000;
  const microSpurKm = microSpurMeters / 1000;
  const tailSpurKm = tailSpurMeters / 1000;

  // General overlap remains a small penalty. Local short reversals get
  // extra weight because they feel much worse to run than a long return leg.
  const penaltyKm =
    overlapRatio * 0.9 +
    localBacktrackKm * 3.5 +
    shortRepeatedRunKm * 1.8 +
    microSpurKm * 6 +
    tailSpurKm * 9;

  return {
    penaltyKm,
    repeatedRatio: overlapRatio,
    microSpurMeters,
    tailSpurMeters,
  };
}

function getRouteSmoothnessPenaltyKm(route: MapboxRoute) {
  const steps = route.legs?.flatMap((leg) => leg.steps || []) ?? [];

  let shortTurnCount = 0;
  let totalTurnCount = 0;
  let ultraShortTurnCount = 0;
  let uTurnCount = 0;

  for (const step of steps) {
    const maneuverType = step?.maneuver?.type ?? "";
    const maneuverModifier = step?.maneuver?.modifier ?? "";
    const isTurnLike =
      maneuverType.includes("turn") ||
      maneuverType === "fork" ||
      maneuverType === "roundabout";

    if (!isTurnLike) continue;

    totalTurnCount += 1;
    if (maneuverModifier.includes("uturn")) {
      uTurnCount += 1;
    }
    const stepDistance = step?.distance ?? 0;
    if (stepDistance < 25) {
      ultraShortTurnCount += 1;
    }
    if (stepDistance < 45) {
      shortTurnCount += 1;
    }
  }

  const routeKm = Math.max((route.distance ?? 0) / 1000, 0.1);
  const turnDensity = totalTurnCount / routeKm;

  // Convert maneuver complexity into a km-equivalent cost so distance can still dominate.
  // Short turns and turn-dense routes are penalized more heavily.
  return (
    uTurnCount * 0.45 +
    ultraShortTurnCount * 0.2 +
    shortTurnCount * 0.14 +
    totalTurnCount * 0.03 +
    Math.max(0, turnDensity - 2.4) * 0.12
  );
}

const SCENIC_WORDS =
  /\b(park|greenway|trail|river|riverside|lake|lakeshore|beach|waterfront|promenade|creek|forest|seawall|boardwalk)\b/;
const STREET_ENDINGS =
  /\b(street|st|avenue|ave|road|rd|drive|dr|boulevard|blvd|way|lane|ln|court|ct|place|pl|crescent|cres|parkway|pkwy|terrace|close)( (north|south|east|west|n|s|e|w|ne|nw|se|sw))?$/;
const MAJOR_ROAD_WORDS =
  /\b(highway|hwy|freeway|expressway|motorway|parkway|pkwy|ramp|state route|county road)\b/;

/**
 * Best guess at "is this stretch scenic?" from its name. Mapbox only returns
 * road classes for driving, so walking routes have nothing better to go on.
 * "Stanley Park Trail" and "Seaside Greenway" count. "Park Street" and
 * "Lake Road" are just streets, so they don't.
 */
export function isScenicName(name: string) {
  const n = name.trim().toLowerCase().replace(/\.$/, "");
  return SCENIC_WORDS.test(n) && !STREET_ENDINGS.test(n);
}

export function isMajorRoadName(name: string) {
  return MAJOR_ROAD_WORDS.test(name.trim().toLowerCase());
}

function getRoadFeel(route: MapboxRoute) {
  const steps = (route.legs ?? []).flatMap((leg) => leg.steps ?? []);
  let total = 0;
  let path = 0;
  let scenic = 0;
  let major = 0;
  let turnCount = 0;

  for (const step of steps) {
    const meters = Math.max(step.distance ?? 0, 0);
    const name = step.name?.trim() ?? "";
    total += meters;

    if (["turn", "fork", "merge", "roundabout"].includes(step.maneuver?.type ?? "")) {
      turnCount += 1;
    }
    if (!name) continue;
    if (isGenericPathName(name)) path += meters;
    if (isScenicName(name)) scenic += meters;
    if (isMajorRoadName(name)) major += meters;
  }

  const ratio = (meters: number) => (total > 0 ? meters / total : 0);
  return {
    pathRatio: ratio(path),
    scenicRatio: ratio(scenic),
    majorRoadRatio: ratio(major),
    turnCount,
  };
}

/** How far off the requested distance a route can be and still count as a hit. */
export function toleranceKm(targetKm: number) {
  return Math.max(0.2, targetKm * 0.04);
}

/**
 * Distance comes first, because it is the one thing the runner asked for.
 * Inside the tolerance a miss barely matters (a bit long beats a bit short).
 * Past it, the cost climbs fast enough to outweigh a prettier route.
 */
export function distancePenaltyKm(routeKm: number, targetKm: number) {
  const diff = Math.abs(routeKm - targetKm);
  const gentle = diff * (routeKm >= targetKm ? 0.35 : 0.95);
  const beyond = Math.max(0, diff - toleranceKm(targetKm));
  return gentle + beyond * 3;
}

/** Everything is measured in "extra km of annoyance". Lower is better. */
export function scoreRoute(route: MapboxRoute, targetKm: number): RouteMetrics {
  const routeKm = (route.distance ?? 0) / 1000;
  const overlap = getRouteOverlapStats(route);
  const feel = getRoadFeel(route);
  const hasMicroSpur =
    overlap.microSpurMeters >= 20 || overlap.tailSpurMeters >= 35;

  const score =
    distancePenaltyKm(routeKm, targetKm) +
    getRouteSmoothnessPenaltyKm(route) +
    overlap.penaltyKm +
    (hasMicroSpur ? 2.25 : 0) +
    feel.majorRoadRatio * 0.75 -
    (feel.pathRatio * 0.4 + feel.scenicRatio * 0.55);

  return {
    score,
    routeKm,
    distanceDiffKm: Math.abs(routeKm - targetKm),
    repeatedRatio: overlap.repeatedRatio,
    hasMicroSpur,
    ...feel,
  };
}

/** The label people see. Plain cut-offs, so the app can say why. */
export function rateRoute(m: RouteMetrics, targetKm: number): RouteRating {
  const missRatio = m.distanceDiffKm / targetKm;
  const turnsPerKm = m.turnCount / Math.max(m.routeKm, 0.1);

  if (
    m.distanceDiffKm <= toleranceKm(targetKm) &&
    m.repeatedRatio <= 0.08 &&
    turnsPerKm <= 5 &&
    !m.hasMicroSpur
  ) {
    return "great";
  }
  if (missRatio <= 0.1 && m.repeatedRatio <= 0.25 && turnsPerKm <= 8) {
    return "good";
  }
  return "rough";
}

/** Things worth knowing before you head out. Empty for a clean route. */
export function routeNotes(m: RouteMetrics, targetKm: number) {
  const notes: string[] = [];
  const turnsPerKm = m.turnCount / Math.max(m.routeKm, 0.1);

  if (m.distanceDiffKm > toleranceKm(targetKm)) {
    const direction = m.routeKm > targetKm ? "longer" : "shorter";
    notes.push(`${m.distanceDiffKm.toFixed(1)} km ${direction} than you asked for`);
  }
  if (m.repeatedRatio > 0.08) {
    notes.push(`${Math.round(m.repeatedRatio * 100)}% runs the same stretch twice`);
  }
  if (turnsPerKm > 5) notes.push("Lots of turns");
  if (m.majorRoadRatio > 0.12) notes.push("Uses some bigger roads");
  return notes;
}
