import { describe, expect, it, vi } from "vitest";
import { BusyError, generateRoutes, MAX_LOOKUPS, planShapes, rebuildRoute } from "@/lib/routing/generate";
import { gridDirections } from "./fakeCity";

const start = { lat: 49.2827, lng: -123.1207 };
const city = async (points: Parameters<typeof gridDirections>[0]) => gridDirections(points);

describe("generateRoutes", () => {
  it.each([5, 10, 21.1])("offers three routes close to %s km", async (km) => {
    const { options, lookups } = await generateRoutes({ start, targetKm: km, getDirections: city });
    expect(options).toHaveLength(3);
    expect(lookups).toBeLessThanOrEqual(MAX_LOOKUPS);
    for (const o of options) {
      expect(Math.abs(o.distance_m / 1000 - km) / km).toBeLessThan(0.1);
    }
  });

  it("offers fewer routes rather than one at the wrong distance", async () => {
    // Blocks in the test city are too big to hit 3 km from every direction.
    const { options } = await generateRoutes({ start, targetKm: 3, getDirections: city });
    expect(options.length).toBeGreaterThan(0);
    for (const o of options) expect(Math.abs(o.distance_m / 1000 - 3)).toBeLessThanOrEqual(0.3);
  });

  it("asks for all shapes in a round at the same time", async () => {
    let running = 0;
    let most = 0;
    await generateRoutes({
      start,
      targetKm: 5,
      getDirections: async (points) => {
        most = Math.max(most, ++running);
        await new Promise((r) => setTimeout(r, 5));
        running--;
        return gridDirections(points);
      },
    });
    expect(most).toBe(8);
  });

  it("never calls a short route the best match when a better distance is on offer", async () => {
    // Seen on the live site: a tidy 4.5 km loop beat a slightly twisty 4.94 km one.
    let n = 0;
    const city5 = async (points: Parameters<typeof gridDirections>[0]) => {
      const r = gridDirections(points);
      const isTidy = n++ % 2 === 0;
      const twisty = Array.from({ length: 40 }, () => ({
        name: "Alley",
        distance: 20,
        maneuver: { type: "turn", modifier: "left" },
      }));
      return isTidy
        ? { ...r, distance: 4500 }
        : { ...r, distance: 4940, legs: [{ steps: twisty }] };
    };
    const { options } = await generateRoutes({ start, targetKm: 5, getDirections: city5 });
    expect(options[0].distance_m).toBe(4940);
  });

  it("corrects a city where every route comes back far too long", async () => {
    const winding = async (points: Parameters<typeof gridDirections>[0]) => {
      const r = gridDirections(points);
      return { ...r, distance: r.distance * 1.6 };
    };
    const { options } = await generateRoutes({ start, targetKm: 5, getDirections: winding });
    expect(Math.abs(options[0].distance_m / 1000 - 5)).toBeLessThan(0.4);
  });

  it("offers different loops for a new variant, and the same loops for the same one", async () => {
    const run = (variant: number) =>
      generateRoutes({ start, targetKm: 5, variant, getDirections: city });
    const [a, again, b] = [await run(0), await run(0), await run(1)];
    expect(again.options).toEqual(a.options);
    expect(b.options[0].waypoints).not.toEqual(a.options[0].waypoints);
  });

  it("still answers when some lookups fail", async () => {
    let n = 0;
    const flaky = async (points: Parameters<typeof gridDirections>[0]) => {
      if (n++ % 2 === 0) throw new Error("timeout");
      return gridDirections(points);
    };
    const { options } = await generateRoutes({ start, targetKm: 5, getDirections: flaky });
    expect(options.length).toBeGreaterThan(0);
  });

  it("stops after one round when Mapbox says it is busy", async () => {
    const busy = vi.fn(async () => {
      throw new BusyError();
    });
    await expect(generateRoutes({ start, targetKm: 5, getDirections: busy })).rejects.toThrow(BusyError);
    expect(busy).toHaveBeenCalledTimes(8);
  });

  it("returns nothing when there are no streets", async () => {
    const { options } = await generateRoutes({ start, targetKm: 5, getDirections: async () => null });
    expect(options).toEqual([]);
  });
});

describe("planShapes", () => {
  it("covers every direction", () => {
    const quarters = new Set(
      planShapes(0).flatMap((s) => s.corners.map((c) => Math.floor(c.bearing / 90)))
    );
    expect(quarters.size).toBe(4);
  });
});

describe("rebuildRoute", () => {
  it("gives the exact route that was shared", async () => {
    const { options } = await generateRoutes({ start, targetKm: 5, getDirections: city });
    const again = await rebuildRoute({
      start,
      waypoints: options[1].waypoints,
      targetKm: 5,
      getDirections: city,
    });
    expect(again?.geojson).toEqual(options[1].geojson);
  });
});
