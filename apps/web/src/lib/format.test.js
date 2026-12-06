import { describe, expect, it } from "vitest";
import {
  formatDuration,
  formatMs,
  formatNumber,
  formatPercent,
  formatRps,
  formatSimTime,
  parseTags,
  titleCase,
} from "./format.js";

describe("format utilities", () => {
  it("formats counts and percentages without inventing precision", () => {
    expect(formatNumber(1234)).toBe("1,234");
    expect(formatNumber(Number.NaN)).toBe("—");
    expect(formatPercent(0.4256, 1)).toBe("42.6%");
    expect(formatPercent(0.4256, 2)).toBe("42.56%");
  });

  it("switches latency units at one second", () => {
    expect(formatMs(4.25)).toBe("4.3 ms");
    expect(formatMs(49.4)).toBe("49 ms");
    expect(formatMs(1200)).toBe("1.20 s");
    expect(formatMs(12_300)).toBe("12.3 s");
  });

  it("formats simulated clock and run duration separately", () => {
    expect(formatSimTime(1234)).toBe("1.2s");
    expect(formatDuration(30_000)).toBe("00:30");
    expect(formatDuration(65_000)).toBe("01:05");
  });

  it("keeps throughput readable across small and large rates", () => {
    expect(formatRps(0.25)).toBe("0.3 req/s");
    expect(formatRps(80)).toBe("80 req/s");
    expect(formatRps(1250)).toBe("1,250 req/s");
  });

  it("normalizes tags and labels", () => {
    expect(parseTags(" Cache, retries, cache ,, Timeout ")).toEqual(["cache", "retries", "timeout"]);
    expect(titleCase("circuit-breaker")).toBe("Circuit Breaker");
  });
});
