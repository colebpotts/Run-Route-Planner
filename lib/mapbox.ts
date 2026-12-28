import { PNG } from "pngjs";
import { measureClimb, type GetHeightTile, type HeightTile } from "./routing/elevation";
import { BusyError, type GetClimb, type GetDirections } from "./routing/generate";
import type { LngLat, MapboxRoute } from "./routing/types";

const TIMEOUT_MS = 6000;
const CLIMB_TIMEOUT_MS = 2500; // nice to have, so never hold the routes up for it
const MAX_CACHED_TILES = 200;

export type Place = { id: string; name: string; detail: string; lng: number; lat: number };

async function getJson(url: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 429) throw new BusyError("Mapbox rate limit reached");
  // Never include the URL in an error: it holds the token and a location.
  if (!res.ok) throw new Error(`Mapbox error ${res.status}`);
  return res.json();
}

export function mapboxDirections(token: string): GetDirections {
  return async (points: LngLat[]) => {
    const coords = points
      .map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`)
      .join(";");
    const data = (await getJson(
      `https://api.mapbox.com/directions/v5/mapbox/walking/${coords}` +
        `?geometries=geojson&overview=full&steps=true&access_token=${token}`
    )) as { routes?: MapboxRoute[] };
    return data.routes?.[0] ?? null;
  };
}

/** Mapbox packs a height into each pixel's colour. This unpacks it. */
export function decodeHeightTile(png: Buffer): HeightTile {
  const { data, width } = PNG.sync.read(png);
  return (x, y) => {
    const i = (y * width + x) * 4;
    return -10000 + (data[i] * 65536 + data[i + 1] * 256 + data[i + 2]) * 0.1;
  };
}

const SEA: HeightTile = () => 0;
const tileCache = new Map<string, Promise<HeightTile>>(); // hills don't move

function heightTiles(token: string): GetHeightTile {
  return (z, x, y) => {
    const key = `${z}/${x}/${y}`;
    const cached = tileCache.get(key);
    if (cached) return cached;

    const tile = (async () => {
      const res = await fetch(
        `https://api.mapbox.com/v4/mapbox.terrain-rgb/${key}.pngraw?access_token=${token}`,
        { signal: AbortSignal.timeout(CLIMB_TIMEOUT_MS) }
      );
      if (res.status === 404) return SEA; // open water has no tile
      if (!res.ok) throw new Error(`Mapbox terrain error ${res.status}`);
      return decodeHeightTile(Buffer.from(await res.arrayBuffer()));
    })();

    if (tileCache.size >= MAX_CACHED_TILES) {
      const oldest = tileCache.keys().next().value;
      if (oldest) tileCache.delete(oldest);
    }
    tileCache.set(key, tile);
    tile.catch(() => tileCache.delete(key)); // let a failed tile be tried again
    return tile;
  };
}

/** A route's climb in metres, or null when the terrain data isn't available. */
export function mapboxClimb(token: string): GetClimb {
  const getTile = heightTiles(token);
  return async (route) => {
    try {
      return await measureClimb(route, getTile);
    } catch (err) {
      console.error("Climb unavailable:", err instanceof Error ? err.message : err);
      return null;
    }
  };
}

type GeocodeFeature = {
  id?: string;
  geometry?: { coordinates?: [number, number] };
  properties?: {
    mapbox_id?: string;
    name?: string;
    name_preferred?: string;
    place_formatted?: string;
  };
};

export async function searchPlaces(
  query: string,
  near: LngLat | null,
  token: string
): Promise<Place[]> {
  const params = new URLSearchParams({
    q: query,
    autocomplete: "true",
    limit: "5",
    types: "address,street,neighborhood,locality,place,postcode",
    access_token: token,
  });
  // About 1 km of precision is plenty for "show nearby results first".
  if (near) params.set("proximity", `${near.lng.toFixed(2)},${near.lat.toFixed(2)}`);

  const data = (await getJson(
    `https://api.mapbox.com/search/geocode/v6/forward?${params}`
  )) as { features?: GeocodeFeature[] };

  return (data.features ?? []).flatMap((f, i) => {
    const coords = f.geometry?.coordinates;
    const name = f.properties?.name_preferred || f.properties?.name;
    if (!coords || !name) return [];
    return [
      {
        id: f.properties?.mapbox_id ?? f.id ?? String(i),
        name,
        detail: f.properties?.place_formatted ?? "",
        lng: coords[0],
        lat: coords[1],
      },
    ];
  });
}
