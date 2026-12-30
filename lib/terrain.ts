import { PNG } from "pngjs";
import { measureClimb, type GetHeightTile, type HeightTile } from "./routing/elevation";
import type { GetClimb } from "./routing/generate";

/**
 * Terrain Tiles on AWS: free, open data, no key needed.
 * https://registry.opendata.aws/terrain-tiles
 *
 * Mapbox has height data too, but downtown it measures the tops of buildings.
 * One 4.3 km loop in Vancouver came out at 108 m of climb. This set measures
 * the ground: 33 m, against 31 m in the Canadian government's own data.
 */
const TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";
const TIMEOUT_MS = 2500; // nice to have, so never hold the routes up for it
const MAX_CACHED_TILES = 200;

/** Each pixel's colour holds a height in metres. This unpacks it. */
export function decodeHeightTile(png: Buffer): HeightTile {
  const { data, width } = PNG.sync.read(png);
  return (x, y) => {
    const i = (y * width + x) * 4;
    return data[i] * 256 + data[i + 1] + data[i + 2] / 256 - 32768;
  };
}

const cache = new Map<string, Promise<HeightTile>>(); // hills don't move

const getTile: GetHeightTile = (z, x, y) => {
  const key = `${z}/${x}/${y}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const tile = (async () => {
    const res = await fetch(`${TILES}/${key}.png`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Terrain tile answered ${res.status}`);
    return decodeHeightTile(Buffer.from(await res.arrayBuffer()));
  })();

  if (cache.size >= MAX_CACHED_TILES) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, tile);
  tile.catch(() => cache.delete(key)); // let a failed tile be tried again
  return tile;
};

/** A route's climb in metres, or null when the terrain data isn't available. */
export const getClimb: GetClimb = async (route) => {
  try {
    return await measureClimb(route, getTile);
  } catch (err) {
    console.error("Climb unavailable:", err instanceof Error ? err.message : err);
    return null;
  }
};
