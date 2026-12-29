import { distanceMeters } from "@/lib/routing/geo";
import type { LngLat, MapboxRoute, MapboxStep, Position } from "@/lib/routing/types";

const BLOCK = 0.001; // about 110 m north-south

/** A made-up city with a perfect street grid, so tests never call Mapbox. */
export function gridDirections(points: LngLat[]): MapboxRoute {
  const cell = (p: LngLat) => [Math.round(p.lng / BLOCK), Math.round(p.lat / BLOCK)];
  const coordinates: Position[] = [];
  const add = (x: number, y: number) => coordinates.push([x * BLOCK, y * BLOCK]);

  let [x, y] = cell(points[0]);
  add(x, y);
  points.slice(1).forEach((point, leg) => {
    const [tx, ty] = cell(point);
    const goX = () => { while (x !== tx) { x += Math.sign(tx - x); add(x, y); } };
    const goY = () => { while (y !== ty) { y += Math.sign(ty - y); add(x, y); } };
    if (leg % 2 === 0) { goX(); goY(); } else { goY(); goX(); }
  });

  const distance = coordinates
    .slice(1)
    .reduce((sum, c, i) => sum + distanceMeters(coordinates[i], c), 0);
  const steps: MapboxStep[] = Array.from({ length: 8 }, () => ({
    name: "Main Street",
    distance: distance / 8,
    duration: 60,
    maneuver: { type: "turn", modifier: "left", instruction: "Turn left" },
  }));
  return { distance, geometry: { coordinates }, legs: [{ steps }] };
}

/** A route with exactly these street names and lengths. */
export function routeWithSteps(steps: MapboxStep[], km = 5): MapboxRoute {
  const coordinates: Position[] = Array.from({ length: 20 }, (_, i) => [i * BLOCK, 49]);
  return { distance: km * 1000, geometry: { coordinates }, legs: [{ steps }] };
}
