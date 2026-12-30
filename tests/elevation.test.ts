import { PNG } from "pngjs";
import { describe, expect, it, vi } from "vitest";
import { measureClimb, totalClimb, type GetHeightTile } from "@/lib/routing/elevation";
import { generateRoutes } from "@/lib/routing/generate";
import type { MapboxRoute, Position } from "@/lib/routing/types";
import { decodeHeightTile } from "@/lib/terrain";
import { gridDirections } from "./fakeCity";

/** A straight 3 km run east along the equator, on named streets. */
function straightRun(names: string[]): MapboxRoute {
  const coordinates: Position[] = Array.from({ length: 28 }, (_, i) => [i * 0.001, 0]);
  const distance = 27 * 111.19;
  return {
    distance,
    geometry: { coordinates },
    legs: [{ steps: names.map((name) => ({ name, distance: distance / names.length })) }],
  };
}

/** Terrain where height depends only on how far east you are, in degrees. */
const terrain =
  (height: (lng: number) => number): GetHeightTile =>
  async (z, x) =>
  (px) =>
    height((((x * 256 + px) / (256 * 2 ** z)) * 360) - 180);

describe("totalClimb", () => {
  it("adds up only the uphill parts", () => {
    expect(totalClimb([10, 20, 30, 15, 25])).toBe(30);
  });
  it("ignores noise on a flat road", () => {
    expect(totalClimb([5, 6, 5, 7, 5, 6, 5, 7, 6])).toBe(0);
  });
  it("still counts a long, gentle hill", () => {
    const gentle = Array.from({ length: 101 }, (_, i) => i * 0.5);
    expect(totalClimb(gentle)).toBeGreaterThan(45);
  });
});

describe("measureClimb", () => {
  it("measures one 50 m hill, up and down", async () => {
    const hill = terrain((lng) => 50 - Math.abs(lng - 0.0135) * (50 / 0.0135));
    const climb = await measureClimb(straightRun(["Main Street"]), hill);
    expect(climb).toBeGreaterThan(42);
    expect(climb).toBeLessThanOrEqual(50);
  });

  it("doesn't count the drop to the water under a bridge", async () => {
    // Land is at 30 m. The middle third is water at 0 m.
    const inlet = terrain((lng) => (lng > 0.009 && lng < 0.018 ? 0 : 30));
    const byStreet = await measureClimb(straightRun(["A St", "Low Road", "B St"]), inlet);
    const byBridge = await measureClimb(straightRun(["A St", "Burrard Bridge", "B St"]), inlet);
    expect(byStreet).toBeGreaterThan(20);
    expect(byBridge).toBe(0);
  });
});

describe("decodeHeightTile", () => {
  it("reads a height from a pixel's colour", () => {
    const png = new PNG({ width: 2, height: 1 });
    png.data.set([128, 0, 0, 255, 128, 100, 128, 255]); // 0 m, then 100.5 m
    const tile = decodeHeightTile(PNG.sync.write(png));
    expect(tile(0, 0)).toBeCloseTo(0);
    expect(tile(1, 0)).toBeCloseTo(100.5);
  });
});

describe("climb in route options", () => {
  const base = {
    start: { lat: 49.2827, lng: -123.1207 },
    targetKm: 5,
    getDirections: async (p: Parameters<typeof gridDirections>[0]) => gridDirections(p),
  };

  it("labels the flattest option, and only measures the three on offer", async () => {
    const climbs = [80, 60, 12];
    const getClimb = vi.fn(async () => climbs.shift() ?? null);
    const { options } = await generateRoutes({ ...base, getClimb });
    expect(getClimb).toHaveBeenCalledTimes(3);
    expect(options.map((o) => o.climb_m)).toEqual([80, 60, 12]);
    expect(options[2].badge).toBe("Flattest");
  });

  it("still offers routes when terrain data is missing", async () => {
    const { options } = await generateRoutes({ ...base, getClimb: async () => null });
    expect(options).toHaveLength(3);
    expect(options.some((o) => o.badge === "Flattest")).toBe(false);
  });
});
