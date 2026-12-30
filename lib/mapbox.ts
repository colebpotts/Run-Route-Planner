import { BusyError, type GetDirections } from "./routing/generate";
import type { LngLat, MapboxRoute } from "./routing/types";

const TIMEOUT_MS = 6000;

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
