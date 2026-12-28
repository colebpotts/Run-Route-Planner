export const DEFAULT_PACE = 360; // seconds per km, so 6:00
export const MIN_PACE = 180;
export const MAX_PACE = 720;
export const PACE_STEP = 15;

export function clampPace(seconds: number) {
  return Math.min(MAX_PACE, Math.max(MIN_PACE, seconds));
}

/** 330 becomes "5:30". */
export function formatPace(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Reads a saved pace. Anything odd falls back to the default. */
export function parsePace(saved: string | null) {
  const value = Number(saved);
  return saved && Number.isInteger(value) && clampPace(value) === value
    ? value
    : DEFAULT_PACE;
}

/** "29 min", or "1 h 45 min" for longer runs. */
export function runTime(meters: number, pace: number) {
  const minutes = Math.round(((meters / 1000) * pace) / 60);
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ""}`;
}
