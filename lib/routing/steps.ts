import type { MapboxRoute, MapboxStep, RouteStep } from "./types";

export function isGenericPathName(name: string | null) {
  if (!name) return true;
  const normalized = name.trim().toLowerCase();
  if (!normalized) return true;

  const genericTerms = [
    "walkway",
    "crosswalk",
    "sidewalk",
    "path",
    "trail",
    "footway",
    "pedestrian",
    "steps",
    "stair",
    "bridge",
  ];

  return genericTerms.some((term) => normalized.includes(term));
}

function toSentence(text: string) {
  const trimmed = text.trim();
  if (!trimmed) return "Continue.";
  if (/[.!?]$/.test(trimmed)) return trimmed;
  return `${trimmed}.`;
}

function formatInstruction(step: MapboxStep) {
  const maneuverType = step.maneuver?.type ?? null;
  const modifier = step.maneuver?.modifier ?? null;
  const stepName = step.name?.trim() || null;
  const raw = step.maneuver?.instruction?.trim() || "";
  const hasSpecificName = !!stepName && !isGenericPathName(stepName);

  if (maneuverType === "arrive") return "You have arrived at your destination.";

  if (hasSpecificName && maneuverType === "turn" && modifier) {
    return `Turn ${modifier} onto ${stepName}.`;
  }

  if (hasSpecificName && (maneuverType === "fork" || maneuverType === "merge") && modifier) {
    return `Keep ${modifier} onto ${stepName}.`;
  }

  if (hasSpecificName && maneuverType === "depart" && modifier) {
    return `Head ${modifier} on ${stepName}.`;
  }

  if (hasSpecificName && raw && !raw.toLowerCase().includes(stepName.toLowerCase())) {
    return toSentence(`${raw} onto ${stepName}`);
  }

  return toSentence(raw || "Continue");
}

function isCoreManeuverType(type: string | null) {
  if (!type) return false;

  return (
    type === "depart" ||
    type === "arrive" ||
    type === "turn" ||
    type === "fork" ||
    type === "merge" ||
    type === "roundabout" ||
    type === "rotary" ||
    type === "roundabout turn" ||
    type === "end of road"
  );
}

export function simplifyRouteSteps(steps: RouteStep[]) {
  if (steps.length <= 2) return steps;

  const lastIdx = steps.length - 1;

  const filtered = steps.filter((step, idx) => {
    const isFirst = idx === 0;
    const isLast = idx === lastIdx;
    const isDepart = step.type === "depart";
    const isArrive = step.type === "arrive";
    const isCore = isCoreManeuverType(step.type);
    const hasSpecificName = !!step.name && !isGenericPathName(step.name);
    const hasGenericName = !!step.name && isGenericPathName(step.name);

    if (isFirst || isLast) return true;
    if (isDepart || isArrive) return false; // remove waypoint boundary noise

    // Drop near-zero connector steps unless this is the final instruction.
    if (step.distance_m < 8) return false;

    // Keep meaningful named-road maneuvers even if shorter.
    if (hasSpecificName && isCore && step.distance_m >= 20) return true;

    // Hide short generic path instructions (walkway/crosswalk/etc).
    if (hasGenericName && step.distance_m < 140) return false;

    // Hide tiny turn instructions unless they involve a specific road name.
    if (!hasSpecificName && isCore && step.distance_m < 45) return false;

    // Non-core guidance must cover a reasonable stretch to be useful.
    if (!isCore && step.distance_m < 220) return false;

    return true;
  });

  const merged: RouteStep[] = [];
  for (const step of filtered) {
    const lastMerged = merged[merged.length - 1];
    if (
      lastMerged &&
      lastMerged.instruction.trim().toLowerCase() ===
        step.instruction.trim().toLowerCase() &&
      lastMerged.type === step.type &&
      lastMerged.modifier === step.modifier
    ) {
      lastMerged.distance_m += step.distance_m;
      lastMerged.duration_s += step.duration_s;
      continue;
    }

    // De-noise tiny left/right zig-zags on unnamed connectors.
    const previousStep = merged[merged.length - 1];
    const prevDir = previousStep?.modifier?.includes("left")
      ? "left"
      : previousStep?.modifier?.includes("right")
        ? "right"
        : null;
    const currDir = step.modifier?.includes("left")
      ? "left"
      : step.modifier?.includes("right")
        ? "right"
        : null;
    const isOppositeZigZag =
      previousStep &&
      previousStep.type === "turn" &&
      step.type === "turn" &&
      prevDir &&
      currDir &&
      prevDir !== currDir &&
      (previousStep.distance_m ?? 0) <= 70 &&
      (step.distance_m ?? 0) <= 70 &&
      isGenericPathName(previousStep.name) &&
      isGenericPathName(step.name);

    if (isOppositeZigZag) {
      previousStep.distance_m += step.distance_m;
      previousStep.duration_s += step.duration_s;
      previousStep.instruction = "Continue straight.";
      previousStep.type = null;
      previousStep.modifier = null;
      previousStep.name = null;
      continue;
    }

    merged.push({ ...step });
  }

  return merged;
}

/** Turn Mapbox's raw steps into short, readable directions. */
export function buildSteps(route: MapboxRoute): RouteStep[] {
  const raw = (route.legs ?? []).flatMap((leg) =>
    (leg.steps ?? []).map((s) => ({
      instruction: formatInstruction(s),
      distance_m: s.distance ?? 0,
      duration_s: s.duration ?? 0,
      location: s.maneuver?.location ?? null,
      type: s.maneuver?.type ?? null,
      modifier: s.maneuver?.modifier ?? null,
      name: s.name ?? null,
    }))
  );
  return simplifyRouteSteps(raw);
}
