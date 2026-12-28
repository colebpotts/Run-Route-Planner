import { describe, expect, it } from "vitest";
import {
  distancePenaltyKm,
  isMajorRoadName,
  isScenicName,
  rateRoute,
  routeNotes,
  scoreRoute,
  toleranceKm,
} from "@/lib/routing/score";
import type { RouteMetrics } from "@/lib/routing/types";
import { gridDirections, routeWithSteps } from "./fakeCity";

const clean: RouteMetrics = {
  score: 0,
  routeKm: 5,
  distanceDiffKm: 0,
  repeatedRatio: 0,
  hasMicroSpur: false,
  pathRatio: 0,
  scenicRatio: 0,
  majorRoadRatio: 0,
  turnCount: 10,
};

describe("street names", () => {
  it.each(["Stanley Park Trail", "Seaside Greenway", "Lakeshore Path", "Seawall"])(
    "%s is scenic",
    (name) => expect(isScenicName(name)).toBe(true)
  );
  it.each(["Park Street", "John Nolen Parkway", "Lake Road", "Beach Avenue West", "Parker Street"])(
    "%s is just a street",
    (name) => expect(isScenicName(name)).toBe(false)
  );
  it("knows a parkway is a big road", () => {
    expect(isMajorRoadName("John Nolen Parkway")).toBe(true);
    expect(isMajorRoadName("Main Street")).toBe(false);
  });
});

describe("distancePenaltyKm", () => {
  it("prefers slightly long over slightly short", () => {
    expect(distancePenaltyKm(5.1, 5)).toBeLessThan(distancePenaltyKm(4.9, 5));
  });
  it("makes a big miss cost far more than a small one", () => {
    expect(distancePenaltyKm(4.32, 5)).toBeGreaterThan(5 * distancePenaltyKm(4.85, 5));
  });
});

describe("scoreRoute", () => {
  it("ranks a route on target above a prettier one that misses", () => {
    const step = (name: string) => ({ name, distance: 2500, maneuver: { type: "turn" } });
    const onTarget = scoreRoute(routeWithSteps([step("Main Street"), step("Oak Street")], 5), 5);
    const scenic = scoreRoute(routeWithSteps([step("Seaside Greenway"), step("Seawall")], 4.3), 5);
    expect(onTarget.score).toBeLessThan(scenic.score);
  });

  it("spots an out-and-back", () => {
    const a = { lat: 49, lng: -123 };
    const outAndBack = gridDirections([a, { lat: 49, lng: -122.98 }, a]);
    expect(scoreRoute(outAndBack, 3).repeatedRatio).toBeGreaterThan(0.4);
  });
});

describe("rateRoute and routeNotes", () => {
  it("calls a clean, on-target route great, with nothing to warn about", () => {
    expect(rateRoute(clean, 5)).toBe("great");
    expect(routeNotes(clean, 5)).toEqual([]);
  });
  it("calls a 0.68 km miss on a 5 km run rough, and says why", () => {
    const short = { ...clean, routeKm: 4.32, distanceDiffKm: 0.68 };
    expect(rateRoute(short, 5)).toBe("rough");
    expect(routeNotes(short, 5)).toEqual(["0.7 km shorter than you asked for"]);
  });
  it("allows more slack on longer runs", () => {
    expect(toleranceKm(3)).toBe(0.2);
    expect(toleranceKm(20)).toBeCloseTo(0.8);
  });
});
