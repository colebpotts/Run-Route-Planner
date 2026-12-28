import { describe, expect, it } from "vitest";
import { clampPace, DEFAULT_PACE, formatPace, parsePace, runTime } from "@/lib/pace";

describe("pace", () => {
  it("formats minutes and seconds", () => {
    expect(formatPace(360)).toBe("6:00");
    expect(formatPace(305)).toBe("5:05");
  });
  it.each([null, "", "abc", "10", "99999", "330.5"])("ignores a bad saved pace: %s", (saved) =>
    expect(parsePace(saved)).toBe(DEFAULT_PACE)
  );
  it("keeps a good saved pace, and stays in range", () => {
    expect(parsePace("330")).toBe(330);
    expect(clampPace(1000)).toBe(720);
  });
  it("turns distance and pace into a time", () => {
    expect(runTime(5000, 360)).toBe("30 min");
    expect(runTime(21100, 300)).toBe("1 h 46 min");
    expect(runTime(10000, 360)).toBe("1 h");
  });
});
