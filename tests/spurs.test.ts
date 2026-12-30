import { describe, expect, it } from "vitest";
import { findSpurs, moveOffSpurs } from "@/lib/routing/spurs";
import type { Position } from "@/lib/routing/types";

// A square loop. One corner sits up a dead-end street, 111 m past the turn.
const loop: Position[] = [
  [0, 0], [0.005, 0], [0.005, 0.005], [0.005, 0.006], [0.005, 0.005], [0, 0.005], [0, 0],
];

describe("spurs", () => {
  it("finds a run out to a dead end and back", () => {
    const [spur, ...rest] = findSpurs(loop);
    expect(rest).toEqual([]);
    expect(spur.tip).toEqual([0.005, 0.006]);
    expect(spur.base).toEqual([0.005, 0.005]);
    expect(Math.round(spur.meters)).toBe(111);
  });

  it("finds nothing on a clean loop", () => {
    expect(findSpurs([[0, 0], [0.005, 0], [0.005, 0.005], [0, 0.005], [0, 0]])).toEqual([]);
  });

  it("moves only the corner that caused the detour", () => {
    const corners = [
      { lng: 0.005, lat: 0 },
      { lng: 0.0052, lat: 0.0061 },
    ];
    const { waypoints, savedMeters } = moveOffSpurs(corners, loop);
    expect(waypoints).toEqual([corners[0], { lng: 0.005, lat: 0.005 }]);
    expect(Math.round(savedMeters)).toBe(222);
  });
});
