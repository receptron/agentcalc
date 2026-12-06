// FORECAST.ETS's seasonality detection, ported from formulon's ets_detect.cpp. Every expected period below is
// the one formulon's compiled detector answers for the same values.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { detectedSeasonality } from "../../src/engine/functions/etsDetect.ts";

const steps = (count: number): number[] => Array.from({ length: count }, (_, index) => index);
const wave =
  (period: number) =>
  (t: number): number =>
    Math.sin((2 * Math.PI * t) / period);
const POWER_OF_TWO_SCALE = 8;

/** A deterministic stream in [0, 1). */
function stream(seed: number): () => number {
  const state = { value: seed >>> 0 || 1 };
  return () => {
    state.value ^= state.value << 13;
    state.value ^= state.value >>> 17;
    state.value ^= state.value << 5;
    state.value >>>= 0;
    return state.value / 2 ** 32;
  };
}

describe("the detected season's length", () => {
  it("is found in a repeating series", () => {
    assert.equal(detectedSeasonality(steps(24).map((t) => [1, -1, -1, 1][t % 4] ?? 0)), 4);
    assert.equal(detectedSeasonality(steps(70).map(wave(7))), 7);
    assert.equal(detectedSeasonality(steps(50).map((t) => (t % 5 === 0 ? 1 : 0))), 5);
    assert.equal(detectedSeasonality(steps(20).map((t) => t % 2)), 2);
  });

  it("is found under a trend, which is removed first", () => {
    assert.equal(detectedSeasonality(steps(60).map((t) => 2 * t + 10 * wave(12)(t))), 12);
    assert.equal(detectedSeasonality(steps(24).map((t) => 5 * t + ([1, -1, -1, 1][t % 4] ?? 0))), 4);
  });

  it("is 2 for the noisy series Excel forecasts as 33.83", () => {
    const values = [20.68, 23.387, 21.379, 23.614, 22.256, 23.242, 25.997, 24.128, 25.926, 25.877, 26.359, 26.985];
    assert.equal(detectedSeasonality(values), 2);
  });

  it("is found in a long series, where the autocorrelation is windowed", () => {
    assert.equal(detectedSeasonality(steps(3000).map((t) => wave(24)(t) + 0.2 * Math.sin(t * 7.3))), 24);
  });

  it("is none for too few points, a constant or a straight line", () => {
    [[], [5], [1, 2], [1, 2, 1], steps(40).map(() => 7), steps(40).map((t) => 3 * t - 2)].forEach((values) => {
      assert.equal(detectedSeasonality(values), 0, JSON.stringify(values));
    });
  });

  it("is none for a slow wave or a repeat longer than half the series", () => {
    assert.equal(detectedSeasonality(steps(30).map((t) => 10 * Math.sin((2 * Math.PI * t) / 40))), 0);
    assert.equal(detectedSeasonality(steps(20).map((t) => (t % 12 === 2 ? 9 : 0))), 0);
  });

  it("is none at the far ends of the number range", () => {
    assert.equal(detectedSeasonality(steps(36).map((t) => 1e300 * wave(6)(t))), 0);
    assert.equal(detectedSeasonality(steps(36).map((t) => 1e-300 * wave(6)(t))), 0);
  });

  it("is 0 or a whole length within half the series, and unchanged by an exact scaling", () => {
    const next = stream(605);
    steps(300).forEach(() => {
      const count = 3 + Math.floor(next() * 400);
      const stretch = 1 + next() * 9;
      const slope = next() < 0.5 ? 0 : 0.3;
      const values = steps(count).map((t) => 10 * Math.sin(t / stretch) + 4 * next() + slope * t);
      const period = detectedSeasonality(values);
      assert.ok(period === 0 || (Number.isInteger(period) && period >= 2 && period <= count / 2), `${count}: ${period}`);
      assert.equal(detectedSeasonality(values.map((value) => value * POWER_OF_TWO_SCALE)), period, `${count}: scaled`);
    });
  });
});
