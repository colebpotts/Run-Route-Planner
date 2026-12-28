import type { LngLat } from "./routing/types";

/**
 * A start point is often someone's home. Two decimals is about 1 km: enough
 * to see which part of a city people run in, not which door they leave from.
 */
export function roughLocation({ lat, lng }: LngLat) {
  return { start_lat: Number(lat.toFixed(2)), start_lng: Number(lng.toFixed(2)) };
}

/** Shared links keep the exact route after "#", so drop it from any URL we log. */
export function stripHash<T>(value: T): T {
  if (typeof value === "string" && /^https?:\/\//.test(value)) {
    return value.split("#")[0] as T;
  }
  return value;
}

/** Cleans every URL in a PostHog event's properties, one level deep. */
export function cleanProperties(props: Record<string, unknown> | undefined) {
  if (!props) return props;
  return Object.fromEntries(
    Object.entries(props).map(([key, value]) => [key, stripHash(value)])
  );
}
