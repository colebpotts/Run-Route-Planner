import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/route/route";
import { cleanProperties, roughLocation } from "@/lib/analytics";
import { routeToGpx, validateGpxTrackMatchesRoute } from "@/lib/export/gpx";
import { createRateLimiter } from "@/lib/limits";
import { buildShareUrl, parseShareHash } from "@/lib/share";
import { gridDirections } from "./fakeCity";

const shared = {
  start: { lat: 49.2827, lng: -123.1207 },
  waypoints: [
    { lat: 49.29, lng: -123.13 },
    { lat: 49.28, lng: -123.14 },
  ],
  km: 5,
};

describe("share links", () => {
  it("survive a round trip", () => {
    const url = new URL(buildShareUrl("https://example.com", shared));
    expect(parseShareHash(url.hash)).toEqual(shared);
    expect(url.search).toBe(""); // nothing about the route is in the page request
  });
  it.each(["", "#start=49,-123", "#start=a,b&via=1,2&km=5", "#start=49,-123&via=99,2&km=5", "#start=49,-123&via=49,-123&km=9999"])(
    "ignore a broken link: %s",
    (hash) => expect(parseShareHash(hash)).toBeNull()
  );
});

describe("analytics", () => {
  it("rounds the start point to about 1 km", () => {
    expect(roughLocation({ lat: 49.28271, lng: -123.12074 })).toEqual({
      start_lat: 49.28,
      start_lng: -123.12,
    });
  });
  it("removes shared routes from URLs", () => {
    expect(cleanProperties({ $current_url: "https://x.app/#start=49.28271", km: 5 })).toEqual({
      $current_url: "https://x.app/",
      km: 5,
    });
  });
});

describe("rate limiter", () => {
  it("blocks after the limit and resets", () => {
    let time = 0;
    const allow = createRateLimiter(2, 1000, () => time);
    expect([allow("a"), allow("a"), allow("a"), allow("b")]).toEqual([true, true, false, true]);
    time = 1001;
    expect(allow("a")).toBe(true);
  });
});

describe("GPX export", () => {
  it("contains every point of the route", () => {
    const { geometry } = gridDirections([shared.start, ...shared.waypoints, shared.start]);
    const line = { type: "LineString" as const, coordinates: geometry.coordinates };
    expect(validateGpxTrackMatchesRoute(routeToGpx(line), { type: "Feature", properties: {}, geometry: line }).ok).toBe(true);
  });
});

describe("GET /api/route", () => {
  const call = (query: string, ip = "1.1.1.1") =>
    GET(new Request(`https://x.app/api/route${query}`, { headers: { "x-forwarded-for": ip } }));

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each(["", "?lat=49&lng=-123", "?lat=49&lng=-123&km=0", "?lat=49&lng=-123&km=500", "?lat=200&lng=0&km=5", "?lat=&lng=&km=5"])(
    "rejects bad input: %s",
    async (query) => expect((await call(query)).status).toBe(400)
  );

  it("says it is busy when Mapbox rate limits us", async () => {
    vi.stubEnv("MAPBOX_SECRET_TOKEN", "test");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 429 })));
    expect((await call("?lat=49&lng=-123&km=5", "2.2.2.2")).status).toBe(503);
  });

  it("limits one person to 10 requests a minute", async () => {
    vi.stubEnv("MAPBOX_SECRET_TOKEN", "test");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ routes: [] })));
    const statuses = [];
    for (let i = 0; i < 11; i++) statuses.push((await call("?lat=49&lng=-123&km=5", "3.3.3.3")).status);
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(404));
    expect(statuses[10]).toBe(429);
  });
});
