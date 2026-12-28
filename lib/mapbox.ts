import { BusyError, type GetDirections } from "./routing/generate";
import type { LngLat, MapboxRoute } from "./routing/types";

const TIMEOUT_MS = 6000;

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
