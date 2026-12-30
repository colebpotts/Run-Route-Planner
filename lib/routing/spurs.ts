import { distanceMeters } from "./geo";
import type { LngLat, Position } from "./types";

const SHORTEST_M = 15; // less than this is just GPS wobble

type Spur = { tip: Position; base: Position; meters: number };

const isSame = (a: Position, b: Position) =>
  Math.abs(a[0] - b[0]) < 1e-5 && Math.abs(a[1] - b[1]) < 1e-5;

/** Places where a route runs out to a point and straight back the same way. */
export function findSpurs(coordinates: Position[]): Spur[] {
  const spurs: Spur[] = [];
  for (let i = 1; i < coordinates.length - 1; i++) {
    let reach = 0;
    let meters = 0;
    while (
      i - reach - 1 >= 0 &&
      i + reach + 1 < coordinates.length &&
      isSame(coordinates[i - reach - 1], coordinates[i + reach + 1])
    ) {
      reach += 1;
      meters += distanceMeters(coordinates[i - reach + 1], coordinates[i - reach]);
    }
    if (meters >= SHORTEST_M) {
      spurs.push({ tip: coordinates[i], base: coordinates[i - reach], meters });
      i += reach;
    }
  }
  return spurs;
}

/**
 * A corner of the loop rarely lands on the best street, and near the coast it
 * can land in the water. The route then runs up a dead end to get as close as
 * it can, and straight back. Move that corner to where the route turned off,
 * and the detour disappears.
 */
export function moveOffSpurs(waypoints: LngLat[], coordinates: Position[]) {
  const moved = [...waypoints];
  const closest = new Map<number, { spur: Spur; away: number }>();

  // Mapbox always takes the short way between corners, so every dead end was
  // caused by one of them. Match each to its nearest corner.
  for (const spur of findSpurs(coordinates)) {
    const distances = waypoints.map((w) => distanceMeters([w.lng, w.lat], spur.tip));
    const away = Math.min(...distances);
    const corner = distances.indexOf(away);
    if (away < (closest.get(corner)?.away ?? Infinity)) closest.set(corner, { spur, away });
  }

  let savedMeters = 0;
  for (const [corner, { spur }] of closest) {
    moved[corner] = { lng: spur.base[0], lat: spur.base[1] };
    savedMeters += spur.meters * 2;
  }
  return { waypoints: moved, savedMeters };
}
