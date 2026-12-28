import { distanceMeters } from "./geo";
import type { MapboxRoute, Position } from "./types";

const TILE_PIXELS = 256;
const SAMPLE_EVERY_M = 30;
const SMOOTH_OVER = 5; // samples, so about 150 m
const IGNORE_BUMPS_UNDER_M = 3;

/** Height in metres at a pixel of one map tile. */
export type HeightTile = (x: number, y: number) => number;
export type GetHeightTile = (z: number, x: number, y: number) => Promise<HeightTile>;

/** Points every 30 m along the route, each with its distance from the start. */
function sample(coordinates: Position[]) {
  const points: { at: number; position: Position }[] = [];
  let travelled = 0;
  let next = 0;

  for (let i = 1; i < coordinates.length; i++) {
    const a = coordinates[i - 1];
    const b = coordinates[i];
    const length = distanceMeters(a, b);
    while (length > 0 && next <= travelled + length) {
      const t = (next - travelled) / length;
      points.push({
        at: next,
        position: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
      });
      next += SAMPLE_EVERY_M;
    }
    travelled += length;
  }
  return points;
}

/** Where the route is on a bridge or in a tunnel, as [from, to] in metres. */
function offGroundStretches(route: MapboxRoute) {
  const stretches: [number, number][] = [];
  let at = 0;
  for (const step of (route.legs ?? []).flatMap((leg) => leg.steps ?? [])) {
    const end = at + (step.distance ?? 0);
    if (/\b(bridge|tunnel|viaduct|overpass)\b/i.test(step.name ?? "")) {
      stretches.push([at, end]);
    }
    at = end;
  }
  return stretches;
}

/**
 * The map stores the height of the ground, or of the water under a bridge.
 * Without this, crossing a bridge looks like running down to the sea and back.
 */
function bridgeGaps(heights: number[], onGround: boolean[]) {
  const result = [...heights];
  for (let i = 0; i < result.length; i++) {
    if (onGround[i]) continue;
    let end = i;
    while (end < result.length && !onGround[end]) end++;
    const from = i > 0 ? result[i - 1] : (heights[end] ?? heights[i]);
    const to = end < result.length ? heights[end] : from;
    const span = end - i + 1;
    for (let j = i; j < end; j++) result[j] = from + ((to - from) * (j - i + 1)) / span;
    i = end;
  }
  return result;
}

function smooth(values: number[]) {
  const reach = Math.floor(SMOOTH_OVER / 2);
  return values.map((_, i) => {
    const near = values.slice(Math.max(0, i - reach), i + reach + 1);
    return near.reduce((sum, v) => sum + v, 0) / near.length;
  });
}

/** Adds up the uphill parts, skipping bumps too small to trust or to feel. */
export function totalClimb(heights: number[]) {
  let climb = 0;
  let low = heights[0] ?? 0;
  for (const height of heights) {
    if (height < low) {
      low = height;
    } else if (height - low >= IGNORE_BUMPS_UNDER_M) {
      climb += height - low;
      low = height;
    }
  }
  return climb;
}

/** Longer runs use coarser tiles, so a marathon doesn't need hundreds. */
function zoomFor(routeKm: number) {
  if (routeKm <= 12) return 14;
  return routeKm <= 25 ? 13 : 12;
}

function toPixel([lng, lat]: Position, zoom: number) {
  const size = TILE_PIXELS * 2 ** zoom;
  const sin = Math.sin((lat * Math.PI) / 180);
  return {
    x: ((lng + 180) / 360) * size,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size,
  };
}

/** Total climb of a route in metres. */
export async function measureClimb(route: MapboxRoute, getTile: GetHeightTile) {
  const points = sample(route.geometry.coordinates);
  const zoom = zoomFor(route.distance / 1000);
  const stretches = offGroundStretches(route);

  const heights = await Promise.all(
    points.map(async ({ position }) => {
      const { x, y } = toPixel(position, zoom);
      const tile = await getTile(
        zoom,
        Math.floor(x / TILE_PIXELS),
        Math.floor(y / TILE_PIXELS)
      );
      return tile(Math.floor(x % TILE_PIXELS), Math.floor(y % TILE_PIXELS));
    })
  );
  const onGround = points.map(
    ({ at }) => !stretches.some(([from, to]) => at >= from && at <= to)
  );

  return Math.round(totalClimb(smooth(bridgeGaps(heights, onGround))));
}
