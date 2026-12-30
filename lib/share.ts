import { isValidPoint, MAX_KM, MIN_KM } from "./limits";
import type { LngLat } from "./routing/types";

export type SharedRoute = { start: LngLat; waypoints: LngLat[]; km: number };

const formatPoint = (p: LngLat) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;

export function parsePoints(value: string | null): LngLat[] | null {
  if (!value) return null;
  const points = value.split(";").map((pair) => {
    const [lat, lng, ...rest] = pair.split(",").map(Number);
    return rest.length === 0 && Number.isFinite(lat) && Number.isFinite(lng)
      ? { lat, lng }
      : null;
  });
  return points.every((p): p is LngLat => p !== null && isValidPoint(p)) ? points : null;
}

export const formatPoints = (points: LngLat[]) => points.map(formatPoint).join(";");

/**
 * The route goes after the "#", which browsers leave out when they load a page.
 * That keeps it out of page-view analytics. The app still sends the start point
 * to /api/route afterwards, because it needs it to rebuild the route.
 */
export function buildShareUrl(origin: string, { start, waypoints, km }: SharedRoute) {
  return `${origin}/#start=${formatPoint(start)}&via=${formatPoints(waypoints)}&km=${km}`;
}

export function parseShareHash(hash: string): SharedRoute | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const start = parsePoints(params.get("start"));
  const waypoints = parsePoints(params.get("via"));
  const km = Number(params.get("km"));

  if (!start || start.length !== 1 || !waypoints || waypoints.length > 3) return null;
  if (!Number.isFinite(km) || km < MIN_KM || km > MAX_KM) return null;
  return { start: start[0], waypoints, km };
}
