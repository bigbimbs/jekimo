import { describe, expect, it } from "vitest";
import { formatDuration } from "./format";

describe("formatDuration", () => {
  it.each([
    [0, "0 ms"],
    [42.4, "42 ms"],
    [999, "999 ms"],
    [999.6, "1 sec"],
    [1500, "1.5 sec"],
    [59_940, "59.9 sec"],
    [59_960, "1 min"],
    [61_000, "1 min 1 sec"],
    [3_569_000, "59 min 29 sec"],
    [3_599_400, "1 hr"],
    [7_200_000, "2 hr"],
    [7_290_000, "2 hr 2 min"],
    [86_370_000, "1 day"],
    [90_061_000, "1 day 1 hr"],
  ])("formats %d ms as %s", (ms, expected) => {
    expect(formatDuration("en", ms)).toBe(expected);
  });

  it("never shows a negative duration", () => {
    expect(formatDuration("en", -5)).toBe("0 ms");
  });
});
