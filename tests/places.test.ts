import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  areaFromHeaders,
  cleanQuery,
  rankByName,
  searchPlaces,
  withoutRepeats,
  type Place,
  type PlaceKind,
} from "@/lib/places";

const feature = (name: string, type: string, lng = -123.15, lat = 49.268, extra = {}) => ({
  geometry: { coordinates: [lng, lat] },
  properties: {
    mapbox_id: `${type}-${name}`,
    name,
    feature_type: type,
    place_formatted: "Vancouver, British Columbia, Canada",
    context: { place: { name: "Vancouver" } },
    ...extra,
  },
});

/** Answers each Mapbox search with a list, or fails it with a status code. */
function mockMapbox(geocoding: object[] | number, searchBox: object[] | number) {
  const calls: URL[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    calls.push(new URL(url));
    const answer = url.includes("geocode") ? geocoding : searchBox;
    return typeof answer === "number"
      ? new Response("{}", { status: answer })
      : Response.json({ features: answer });
  });
  return calls;
}

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("cleanQuery", () => {
  it.each([
    ["#405 - 2255 W 4th Ave", "2255 W 4th Ave"],
    ["405-2255 W 4th Ave, Vancouver", "2255 W 4th Ave, Vancouver"],
    ["Unit 12, 2255 W 4th Ave", "2255 W 4th Ave"],
    ["apt 3B 2255 W 4th Ave", "2255 W 4th Ave"],
    ["2255 W 4th Ave Apt 405, Vancouver", "2255 W 4th Ave, Vancouver"],
    ["2255 W 4th Ave #405", "2255 W 4th Ave"],
    ["  2255   W 4th   Ave ", "2255 W 4th Ave"],
  ])("%s", (raw, clean) => expect(cleanQuery(raw)).toBe(clean));

  it.each([
    "37-10 30th St, Queens",
    "114-05 Queens Blvd",
    "Kits Beach",
    "V6K 1N9",
    "100 Suite Street",
    "100 Unit Road, Reno",
    "1055 Canada Place",
    "United Center",
    "Aptos, California",
  ])("leaves %s alone", (query) => expect(cleanQuery(query)).toBe(query));
});

describe("searchPlaces", () => {
  it("puts addresses first when the text starts with a number", async () => {
    mockMapbox([feature("2255 West 4th Avenue", "address")], [feature("2255 Cafe", "poi", -123.2)]);
    const names = (await searchPlaces("2255 W 4th", null, "t")).map((p) => p.name);
    expect(names).toEqual(["2255 West 4th Avenue", "2255 Cafe"]);
  });

  it("finds landmarks, and puts them first when the text is a name", async () => {
    mockMapbox(
      [feature("Kitsilano", "neighborhood", -123.17)],
      [feature("Kitsilano Beach", "poi", -123.155, 49.275, { full_address: "1499 Arbutus St, Vancouver" })]
    );
    const [first, second] = await searchPlaces("kits beach", null, "t");
    expect(first).toMatchObject({ name: "Kitsilano Beach", kind: "place", detail: "1499 Arbutus St, Vancouver" });
    expect(second).toMatchObject({ name: "Kitsilano", kind: "area", city: "Vancouver" });
  });

  it("shows a place once when both searches find it", async () => {
    const same = feature("2255 West 4th Avenue", "address");
    mockMapbox([same], [{ ...same, properties: { ...same.properties, place_formatted: "Vancouver BC" } }]);
    expect(await searchPlaces("2255 W 4th", null, "t")).toHaveLength(1);
  });

  it.each([
    [500, [feature("A", "poi")]],
    [[feature("A", "address")], 403],
  ])("still answers when one search fails", async (geocoding, searchBox) => {
    mockMapbox(geocoding, searchBox);
    expect(await searchPlaces("abc", null, "t")).toHaveLength(1);
  });

  it("fails only when both do", async () => {
    mockMapbox(500, 500);
    await expect(searchPlaces("abc", null, "t")).rejects.toThrow();
  });

  it("looks near the given point, but only to about 1 km", async () => {
    const calls = mockMapbox([], []);
    await searchPlaces("State Street", { lat: 43.07473, lng: -89.38414 }, "t");
    expect(calls.map((u) => u.searchParams.get("proximity"))).toEqual(["-89.38,43.07", "-89.38,43.07"]);
  });
});

describe("rankByName", () => {
  const madison = { lat: 43.07, lng: -89.38 };
  const place = (name: string, kind: PlaceKind, lng = -89.39, lat = 43.07): Place => ({
    id: `${name}${lng}${kind}`, name, detail: `${lng}`, city: null, kind, lng, lat,
  });
  const names = (query: string, places: Place[]) =>
    rankByName(places, query, madison).map((p) => `${p.name} (${p.kind})`);

  it("puts the street above the bar named after it", () => {
    expect(
      names("State Street", [
        place("State Street Brats", "place"),
        place("State Street", "place"),
        place("State Street", "street", -87.6, 41.8), // Chicago
        place("State Street", "street"),
      ])
    ).toEqual([
      "State Street (street)",
      "State Street (place)",
      "State Street Brats (place)",
      "State Street (street)",
    ]);
  });

  it("understands short forms and ignores the city", () => {
    expect(names("w washington ave, madison", [
      place("Washington Cafe", "place"),
      place("West Washington Avenue", "street"),
    ])[0]).toBe("West Washington Avenue (street)");
  });

  it("puts a far-off exact name above nearby places that only look similar", () => {
    expect(names("Stanley Park", [
      place("Park Stanley Dental", "place"),
      place("Stanley Park", "place", -123.14, 49.3),
    ])[0]).toBe("Stanley Park (place)");
  });
});

describe("withoutRepeats", () => {
  it("keeps two branches of the same cafe", () => {
    const cafe = (lng: number, detail: string): Place => ({
      id: detail, name: "Cafe", detail, city: null, kind: "place", lng, lat: 49.26,
    });
    expect(withoutRepeats([cafe(-123.1, "Main St"), cafe(-123.2, "Oak St")])).toHaveLength(2);
  });
});

describe("areaFromHeaders", () => {
  it("reads the rough area, or nothing", () => {
    const headers = new Headers({ "x-vercel-ip-latitude": "43.07", "x-vercel-ip-longitude": "-89.38" });
    expect(areaFromHeaders(headers)).toEqual({ lat: 43.07, lng: -89.38 });
    expect(areaFromHeaders(new Headers())).toBeNull();
  });
});
