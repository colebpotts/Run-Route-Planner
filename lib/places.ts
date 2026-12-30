import { distanceMeters } from "./routing/geo";
import type { LngLat } from "./routing/types";

const MAX_RESULTS = 6;
const SAME_PLACE_M = 60;
const NEARBY_M = 50_000;
const TIMEOUT_MS = 4000;

export type PlaceKind = "address" | "street" | "area" | "place";

export type Place = {
  id: string;
  name: string; // "2255 West 4th Avenue"
  detail: string; // "Vancouver, British Columbia V6K 1N9, Canada"
  city: string | null;
  kind: PlaceKind;
  lng: number;
  lat: number;
};

// Both Mapbox searches answer in this shape.
type Feature = {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    mapbox_id?: string;
    name?: string;
    name_preferred?: string;
    feature_type?: string;
    address?: string;
    place_formatted?: string;
    full_address?: string;
    context?: { place?: { name?: string } };
  };
};

/**
 * People paste addresses with an apartment number. A run starts at the front
 * door of the building, so drop it: it only makes the match harder.
 *
 *   "#405 - 2255 W 4th Ave", "405-2255 W 4th Ave", "2255 W 4th Ave Apt 405"
 *
 * "37-10 30th St" stays as it is. That is one house number in Queens, New York,
 * and the part after the dash is always two digits there.
 */
export function cleanQuery(raw: string) {
  return raw
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:#|unit|apt\.?|apartment|suite|ste\.?)\s*#?(?:\w*\d\w*|[a-z])\s*[-,]?\s+(?=\d)/i, "")
    .replace(/^#?\d+[a-z]?\s*-\s*(?=\d{3,}[a-z]?\s)/i, "")
    .replace(/,?\s+(?:#|unit|apt\.?|apartment|suite|ste\.?)\s*#?(?:\w*\d\w*|[a-z])(?=,|$)/i, "");
}

function kindOf(type: string | undefined): PlaceKind {
  if (type === "address" || type === "street") return type;
  return type === "poi" ? "place" : "area";
}

export function toPlaces(features: Feature[] | undefined): Place[] {
  return (features ?? []).flatMap(({ geometry, properties: p }, i) => {
    const coords = geometry?.coordinates;
    const name = p?.name_preferred || p?.name;
    if (!coords || !name) return [];
    const kind = kindOf(p?.feature_type);
    // A cafe or park is easier to recognize with its street.
    const detail = kind === "place" && p?.full_address ? p.full_address : p?.place_formatted;
    return [
      {
        id: p?.mapbox_id ?? `${name}-${i}`,
        name,
        detail: detail ?? "",
        city: p?.context?.place?.name ?? null,
        kind,
        lng: coords[0],
        lat: coords[1],
      },
    ];
  });
}

const SHORT_FORMS: Record<string, string> = {
  st: "street", ave: "avenue", av: "avenue", rd: "road", dr: "drive", blvd: "boulevard",
  pl: "place", ct: "court", ln: "lane", cres: "crescent", hwy: "highway", pkwy: "parkway",
  n: "north", s: "south", e: "east", w: "west",
};

/** "W 4th Ave." and "West 4th Avenue" become the same text. */
function plainName(name: string) {
  return name
    .toLowerCase()
    .replace(/[.']/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) => SHORT_FORMS[word] ?? word)
    .join(" ");
}

/**
 * Mapbox tends to put a bar called "State Street Brats" above State Street.
 * When someone types a name, show the thing with that name first, starting
 * with the one nearby, and streets and neighbourhoods before businesses.
 */
export function rankByName(places: Place[], query: string, near: LngLat | null) {
  const wanted = plainName(query.split(",")[0]);
  const rank = (place: Place) => {
    const name = plainName(place.name);
    const isExact = name === wanted;
    const isNearby =
      !near ||
      distanceMeters([near.lng, near.lat], [place.lng, place.lat]) < NEARBY_M;
    if (isExact && isNearby) return place.kind === "place" ? 1 : 0;
    if (isNearby && name.startsWith(wanted)) return 2;
    if (isExact) return 3;
    return isNearby ? 4 : 5;
  };
  return places
    .map((place, order) => ({ place, order, rank: rank(place) }))
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .map(({ place }) => place);
}

/** Drops the same place found twice, and keeps the list short. */
export function withoutRepeats(places: Place[]) {
  const kept: Place[] = [];
  for (const place of places) {
    const isRepeat = kept.some(
      (other) =>
        other.name.toLowerCase() === place.name.toLowerCase() &&
        (other.detail === place.detail ||
          distanceMeters([other.lng, other.lat], [place.lng, place.lat]) < SAME_PLACE_M)
    );
    if (!isRepeat) kept.push(place);
    if (kept.length === MAX_RESULTS) break;
  }
  return kept;
}

/**
 * Mapbox has two searches, each better at different things:
 *
 * - Geocoding knows addresses worldwide, but no parks, cafes or landmarks.
 * - Search Box knows those too, but only in the US, Canada and Europe.
 *
 * So ask both at once. If the text starts with a number it is probably an
 * address, and Geocoding's answers go first. Otherwise the closest name wins.
 * If one search fails, use the other.
 */
export async function searchPlaces(
  raw: string,
  near: LngLat | null,
  token: string
): Promise<Place[]> {
  const query = cleanQuery(raw);
  // About 1 km of precision is plenty for "show nearby results first".
  const proximity: Record<string, string> = near
    ? { proximity: `${near.lng.toFixed(2)},${near.lat.toFixed(2)}` }
    : {};

  const ask = async (path: string, params: Record<string, string>) => {
    const search = new URLSearchParams({ q: query, ...params, ...proximity });
    search.set("access_token", token);
    const res = await fetch(`https://api.mapbox.com/search/${path}?${search}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`${path.split("/")[0]} answered ${res.status}`);
    return toPlaces(((await res.json()) as { features?: Feature[] }).features);
  };

  const [addresses, places] = await Promise.allSettled([
    ask("geocode/v6/forward", {
      autocomplete: "true",
      limit: "5",
      types: "address,street,neighborhood,locality,place,postcode",
    }),
    ask("searchbox/v1/forward", {
      auto_complete: "true",
      limit: "5",
      types: "poi,address,street,neighborhood,locality,place,postcode",
    }),
  ]);

  for (const result of [addresses, places]) {
    if (result.status === "rejected") {
      console.error("Place search:", result.reason instanceof Error ? result.reason.message : "failed");
    }
  }
  if (addresses.status === "rejected" && places.status === "rejected") {
    throw new Error("Both place searches failed");
  }

  const byAddress = addresses.status === "fulfilled" ? addresses.value : [];
  const byPlace = places.status === "fulfilled" ? places.value : [];
  return withoutRepeats(
    /^\d/.test(query)
      ? [...byAddress, ...byPlace]
      : rankByName([...byPlace, ...byAddress], query, near)
  );
}

/** The visitor's rough area, which Vercel works out from their connection. */
export function areaFromHeaders(headers: Headers): LngLat | null {
  const lat = Number(headers.get("x-vercel-ip-latitude") || NaN);
  const lng = Number(headers.get("x-vercel-ip-longitude") || NaN);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}
