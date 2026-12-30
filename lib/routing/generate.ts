import { destinationPoint, mainDirection, stretchFrom } from "./geo";
import { rateRoute, routeNotes, scoreRoute, segmentKey, toleranceKm } from "./score";
import { moveOffSpurs } from "./spurs";
import { buildSteps } from "./steps";
import type { LngLat, MapboxRoute, RouteMetrics, RouteOption } from "./types";

const SHAPES = 8; // loop shapes tried per request
const LOOKUPS_PER_ROUND = [SHAPES, SHAPES, SHAPES, 4]; // the last only polishes the best
const OPTIONS = 3; // routes offered to the runner
const DETOUR = 1.3; // streets are about 30% longer than a straight line
const MAX_MISS = 0.1; // don't offer a route more than 10% off if a closer one exists
const MAX_REPEATED = 0.15; // of a route run twice before it counts as doubling back
const MAX_SHARED = 0.6; // two options may share at most this much road

export const MAX_LOOKUPS = LOOKUPS_PER_ROUND.reduce((sum, n) => sum + n, 0);

/** Looks up one walking route through the given points. Null means no route. */
export type GetDirections = (points: LngLat[]) => Promise<MapboxRoute | null>;

/** Measures a route's climb in metres. Null means it isn't known. */
export type GetClimb = (route: MapboxRoute) => Promise<number | null>;

/** Thrown when Mapbox says we have used up our requests for this minute. */
export class BusyError extends Error {}

/** A loop drawn on a blank map: corners at a bearing and a relative distance. */
type Shape = { corners: { bearing: number; reach: number }[] };

type Candidate = {
  route: MapboxRoute;
  waypoints: LngLat[];
  metrics: RouteMetrics;
};

type Measured = Candidate & { climb: number | null };

const FLATTEST_BY_M = 10; // a smaller gap than this isn't worth a label

/**
 * Eight loops spread evenly around the compass. The start sits on the edge of
 * each loop, not in the middle, so the route doesn't cross back past the door.
 * A new `variant` turns the whole set, which is what "New routes" does.
 */
export function planShapes(variant: number): Shape[] {
  const turn = (variant * 17) % 45;
  return Array.from({ length: SHAPES }, (_, i) => {
    const heading = (turn + (i * 360) / SHAPES) % 360;
    const corner = (offset: number, reach: number) => ({
      bearing: (heading + offset + 360) % 360,
      reach,
    });
    // Alternate triangles and four-sided loops.
    return i % 2 === 0
      ? { corners: [corner(-38, 1), corner(38, 1)] }
      : { corners: [corner(-42, 0.8), corner(0, 1.2), corner(42, 0.8)] };
  });
}

/** Straight-line length of a shape whose reach is 1 km. */
function perimeter(shape: Shape) {
  const points = [
    { x: 0, y: 0 },
    ...shape.corners.map(({ bearing, reach }) => ({
      x: reach * Math.sin((bearing * Math.PI) / 180),
      y: reach * Math.cos((bearing * Math.PI) / 180),
    })),
    { x: 0, y: 0 },
  ];
  return points
    .slice(1)
    .reduce((sum, p, i) => sum + Math.hypot(p.x - points[i].x, p.y - points[i].y), 0);
}

function segments(route: MapboxRoute) {
  const coords = route.geometry.coordinates;
  return new Set(coords.slice(1).map((c, i) => segmentKey(coords[i], c)));
}

/**
 * Routes at the right distance come first, unless they double back a lot.
 * Scores only settle the order within each group.
 */
function byBest(targetKm: number) {
  const group = ({ metrics: m }: Candidate) =>
    m.distanceDiffKm <= toleranceKm(targetKm) && m.repeatedRatio <= MAX_REPEATED ? 0 : 1;
  return (a: Candidate, b: Candidate) =>
    group(a) - group(b) || a.metrics.score - b.metrics.score;
}

/** Best routes first, skipping any that is mostly a repeat of one already picked. */
function pickDifferent(candidates: Candidate[], targetKm: number, count: number) {
  const picked: { candidate: Candidate; segments: Set<string> }[] = [];
  const ranked = [...candidates].sort(byBest(targetKm));

  for (const candidate of ranked) {
    const own = segments(candidate.route);
    const tooSimilar = picked.some(({ segments: other }) => {
      const shared = [...own].filter((key) => other.has(key)).length;
      return shared / Math.max(1, Math.min(own.size, other.size)) > MAX_SHARED;
    });
    if (tooSimilar) continue;
    picked.push({ candidate, segments: own });
    if (picked.length === count) break;
  }
  return picked.map((p) => p.candidate);
}

/** One short reason to choose each option. The top route is always "Best match". */
function badges(options: Measured[]) {
  const result: (string | null)[] = options.map((_, i) => (i === 0 ? "Best match" : null));
  if (options.length < 2) return result;

  const award = (label: string, value: (m: RouteMetrics) => number) => {
    const values = options.map((o) => value(o.metrics));
    const best = Math.min(...values);
    const winner = values.indexOf(best);
    const isTie = values.filter((v) => v === best).length > 1;
    if (!isTie && result[winner] === null) result[winner] = label;
  };

  const climbs = options.map((o) => o.climb);
  if (climbs.every((c) => c !== null)) {
    const [lowest, second] = [...climbs].sort((a, b) => a - b);
    const winner = climbs.indexOf(lowest);
    if (second - lowest >= FLATTEST_BY_M && result[winner] === null) {
      result[winner] = "Flattest";
    }
  }
  award("Fewest turns", (m) => m.turnCount);
  award("Closest distance", (m) => Number(m.distanceDiffKm.toFixed(2)));
  award("Most paths", (m) => -Number((m.pathRatio + m.scenicRatio).toFixed(2)));
  award("Least repeated", (m) => Number(m.repeatedRatio.toFixed(2)));
  return result;
}

function toOption(
  c: Measured,
  start: LngLat,
  targetKm: number,
  id: string,
  badge: string | null
): RouteOption {
  const m = c.metrics;
  return {
    id,
    badge,
    name: `${mainDirection(start, c.route.geometry.coordinates)} loop`,
    geojson: {
      type: "Feature",
      properties: {},
      geometry: { type: "LineString", coordinates: c.route.geometry.coordinates },
    },
    waypoints: c.waypoints,
    distance_m: c.route.distance,
    climb_m: c.climb,
    steps: buildSteps(c.route),
    quality: {
      rating: rateRoute(m, targetKm),
      distance_diff_km: Number(m.distanceDiffKm.toFixed(2)),
      repeated_ratio: Number(m.repeatedRatio.toFixed(3)),
      path_ratio: Number(m.pathRatio.toFixed(3)),
      scenic_ratio: Number(m.scenicRatio.toFixed(3)),
      turn_count: m.turnCount,
      notes: routeNotes(m, targetKm),
    },
  };
}

/**
 * Finds up to three running loops of about `targetKm`.
 *
 * 1. Ask Mapbox for all eight shapes at the same time.
 * 2. Improve each one and ask again: move any corner that caused a detour, and
 *    if the route came back 20% too long, shrink it by about 20%.
 * 3. Do that up to three times. Stop early once there are three great,
 *    different routes.
 * 4. Measure the climb of the winners only.
 */
export async function generateRoutes({
  start,
  targetKm,
  variant = 0,
  getDirections,
  getClimb = async () => null,
}: {
  start: LngLat;
  targetKm: number;
  variant?: number;
  getDirections: GetDirections;
  getClimb?: GetClimb;
}): Promise<{ options: RouteOption[]; lookups: number }> {
  const candidates: Candidate[] = [];
  let lookups = 0;
  let wasBusy = false;

  let pending = planShapes(variant).map((shape) => {
    const reachKm = targetKm / (perimeter(shape) * DETOUR);
    return shape.corners.map(({ bearing, reach }) =>
      destinationPoint(start, bearing, reach * reachKm)
    );
  });

  for (const limit of LOOKUPS_PER_ROUND) {
    if (pending.length === 0) break;
    const batch = pending.slice(0, limit);
    lookups += batch.length;

    const found = await Promise.all(
      batch.map(async (waypoints): Promise<Candidate | null> => {
        try {
          const route = await getDirections([start, ...waypoints, start]);
          if (!route || !(route.distance > 0)) return null;
          if (route.geometry.coordinates.length < 2) return null;
          return { route, waypoints, metrics: scoreRoute(route, targetKm) };
        } catch (err) {
          if (err instanceof BusyError) wasBusy = true;
          return null;
        }
      })
    );
    const round = found.filter((c) => c !== null);
    candidates.push(...round);

    const great = candidates.filter((c) => rateRoute(c.metrics, targetKm) === "great");
    if (wasBusy || pickDifferent(great, targetKm, OPTIONS).length === OPTIONS) break;

    pending = round.sort(byBest(targetKm)).flatMap((c) => {
      const { waypoints, savedMeters } = moveOffSpurs(
        c.waypoints,
        c.route.geometry.coordinates
      );
      const newKm = c.metrics.routeKm - savedMeters / 1000;
      if (Math.abs(newKm - targetKm) <= toleranceKm(targetKm)) {
        return savedMeters > 0 ? [waypoints] : []; // already as good as it gets
      }
      const factor = Math.min(2, Math.max(0.5, targetKm / newKm));
      return [waypoints.map((w) => stretchFrom(start, w, factor))];
    });
  }

  if (candidates.length === 0 && wasBusy) throw new BusyError();

  // Two routes at the right distance beat three where one is way off.
  const close = candidates.filter((c) => c.metrics.distanceDiffKm / targetKm <= MAX_MISS);
  const picked = pickDifferent(close.length > 0 ? close : candidates, targetKm, OPTIONS);
  const best = await Promise.all(
    picked.map(async (c) => ({ ...c, climb: await getClimb(c.route) }))
  );
  const labels = badges(best);
  return {
    lookups,
    options: best.map((c, i) =>
      toOption(c, start, targetKm, `${variant}-${i + 1}`, labels[i])
    ),
  };
}

/** Rebuilds one exact route from its corner points. Used by shared links. */
export async function rebuildRoute({
  start,
  waypoints,
  targetKm,
  getDirections,
  getClimb = async () => null,
}: {
  start: LngLat;
  waypoints: LngLat[];
  targetKm: number;
  getDirections: GetDirections;
  getClimb?: GetClimb;
}): Promise<RouteOption | null> {
  const route = await getDirections([start, ...waypoints, start]);
  if (!route || route.geometry.coordinates.length < 2) return null;
  const metrics = scoreRoute(route, targetKm);
  const climb = await getClimb(route);
  return toOption({ route, waypoints, metrics, climb }, start, targetKm, "shared", "Shared with you");
}
