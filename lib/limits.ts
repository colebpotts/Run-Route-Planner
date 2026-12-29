import type { LngLat } from "./routing/types";

export const MIN_KM = 1;
export const MAX_KM = 50;

/** Reads a number from a query string. A missing value is null, not zero. */
export function numberParam(params: URLSearchParams, name: string) {
  const raw = params.get(name);
  if (raw === null || raw.trim() === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export function isValidPoint(p: LngLat) {
  return Math.abs(p.lat) <= 85 && Math.abs(p.lng) <= 180;
}

type Window = { count: number; resetsAt: number };

/**
 * Allows `max` calls per key in each window. It lives in this server's memory,
 * so every Vercel instance counts on its own: it stops a stuck button or a
 * simple script, not a determined attacker. A shared store would fix that.
 */
export function createRateLimiter(max: number, windowMs: number, now = Date.now) {
  const windows = new Map<string, Window>();

  return (key: string) => {
    const time = now();
    if (windows.size > 5000) {
      for (const [k, w] of windows) if (w.resetsAt <= time) windows.delete(k);
    }
    const current = windows.get(key);
    if (!current || current.resetsAt <= time) {
      windows.set(key, { count: 1, resetsAt: time + windowMs });
      return true;
    }
    current.count += 1;
    return current.count <= max;
  };
}

export function clientKey(req: Request) {
  return req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
}
