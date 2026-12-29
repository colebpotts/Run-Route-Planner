import type { Position } from "@/lib/routing/types";

// Small arrows along the route, so it is clear which way to run it.

function calculateBearing(
  point1: Position,
  point2: Position
): number {
  const lat1 = (point1[1] * Math.PI) / 180;
  const lat2 = (point2[1] * Math.PI) / 180;
  const dLng = ((point2[0] - point1[0]) * Math.PI) / 180;

  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);

  const bearing = Math.atan2(y, x);
  return ((bearing * 180) / Math.PI + 360) % 360;
}

function angleDifference(angle1: number, angle2: number): number {
  let diff = Math.abs(angle1 - angle2);
  if (diff > 180) diff = 360 - diff;
  return diff;
}

function isStraightStretch(
  coordinates: Position[],
  index: number,
  windowSize: number = 5,
  maxAngleChange: number = 15
): boolean {
  if (index < windowSize || index >= coordinates.length - windowSize) {
    return false;
  }

  const prevStart = coordinates[index - windowSize];
  const prevEnd = coordinates[index];
  const nextStart = coordinates[index];
  const nextEnd = coordinates[index + windowSize];

  const prevBearing = calculateBearing(prevStart, prevEnd);
  const nextBearing = calculateBearing(nextStart, nextEnd);

  const angleDiff = angleDifference(prevBearing, nextBearing);
  return angleDiff <= maxAngleChange;
}

export function generateArrowMarkers(
  coordinates: Position[]
): GeoJSON.FeatureCollection {
  if (coordinates.length < 10) {
    return { type: "FeatureCollection", features: [] };
  }

  const features: GeoJSON.Feature[] = [];
  const sampleSpacing = Math.max(3, Math.floor(coordinates.length / 20));
  const minSpacing = Math.max(10, Math.floor(coordinates.length / 8));

  let lastArrowIndex = -minSpacing;

  for (
    let i = sampleSpacing * 2;
    i < coordinates.length - sampleSpacing * 2;
    i += sampleSpacing
  ) {
    if (i - lastArrowIndex < minSpacing) continue;
    if (!isStraightStretch(coordinates, i)) continue;

    const current = coordinates[i];
    const lookAhead = Math.min(5, Math.floor((coordinates.length - i) / 2));
    const next = coordinates[Math.min(i + lookAhead, coordinates.length - 1)];

    const bearing = calculateBearing(current, next);

    features.push({
      type: "Feature",
      properties: { bearing },
      geometry: {
        type: "Point",
        coordinates: current,
      },
    });

    lastArrowIndex = i;
  }

  return {
    type: "FeatureCollection",
    features,
  };
}
