import type { LngLat, Position } from "./types";

const EARTH_RADIUS_M = 6371000;
const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

export function distanceMeters(a: Position, b: Position) {
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const dLat = lat2 - lat1;
  const dLng = toRad(b[0] - a[0]);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;

  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** The point you reach by going `distanceKm` from `start` on a compass bearing. */
export function destinationPoint(
  start: LngLat,
  bearingDeg: number,
  distanceKm: number
): LngLat {
  const bearing = toRad(bearingDeg);
  const lat1 = toRad(start.lat);
  const lng1 = toRad(start.lng);
  const d = (distanceKm * 1000) / EARTH_RADIUS_M;

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(d) +
      Math.cos(lat1) * Math.sin(d) * Math.cos(bearing)
  );
  const lng2 =
    lng1 +
    Math.atan2(
      Math.sin(bearing) * Math.sin(d) * Math.cos(lat1),
      Math.cos(d) - Math.sin(lat1) * Math.sin(lat2)
    );

  return {
    lat: toDeg(lat2),
    lng: ((toDeg(lng2) + 540) % 360) - 180, // keep within [-180, 180]
  };
}

const COMPASS = [
  "North",
  "Northeast",
  "East",
  "Southeast",
  "South",
  "Southwest",
  "West",
  "Northwest",
];

/** Which way the route mostly goes, as a word: "Northwest". */
export function mainDirection(start: LngLat, coordinates: Position[]) {
  if (coordinates.length === 0) return "Local";
  const avgLng =
    coordinates.reduce((sum, c) => sum + c[0], 0) / coordinates.length;
  const avgLat =
    coordinates.reduce((sum, c) => sum + c[1], 0) / coordinates.length;
  const dx = (avgLng - start.lng) * Math.cos(toRad(start.lat));
  const dy = avgLat - start.lat;
  const bearing = (toDeg(Math.atan2(dx, dy)) + 360) % 360;
  return COMPASS[Math.round(bearing / 45) % 8];
}

/** Moves a point toward or away from `start`. 1.2 puts it 20% further out. */
export function stretchFrom(start: LngLat, point: LngLat, factor: number): LngLat {
  return {
    lat: start.lat + (point.lat - start.lat) * factor,
    lng: start.lng + (point.lng - start.lng) * factor,
  };
}
