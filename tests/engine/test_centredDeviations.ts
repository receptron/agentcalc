// The deviations SKEW, SKEW.P and KURT weigh: each value less the mean, centred at 0 even when the
// mean of values far from 0 is rounded.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { deviationsFromMean } from "../../src/engine/functions/centredDeviations.ts";

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

describe("deviations from the mean", () => {
  it("are the plain deviations for whole numbers near 0", () => {
    assert.deepEqual(deviationsFromMean([1, 2, 3, 6]), [-2, -1, 0, 3]);
  });

  it("sum to 0 for values far from 0, where the mean itself is rounded", () => {
    const values = [1, 2, 4, 8, 3, 5, 9, 2, 7, 11, 6].map((value) => 1e9 + value * 0.37);
    const deviations = deviationsFromMean(values);
    assert.ok(Math.abs(sum(deviations)) <= 1e-12, `sum ${sum(deviations)}`);
  });

  it("are the exact deviations of whole numbers near 1E12", () => {
    assert.deepEqual(deviationsFromMean([1e12 + 1, 1e12 + 2, 1e12 + 6]), [-2, -1, 3]);
  });

  it("are all 0 for values that are all the same, however far from 0", () => {
    assert.deepEqual(deviationsFromMean([28.67, 28.67, 28.67]), [0, 0, 0]);
    assert.deepEqual(deviationsFromMean([1e15 + 0.125, 1e15 + 0.125]), [0, 0]);
  });
});

describe("samples at the edges", () => {
  it("answers no deviations for no values, and 0 for one", () => {
    assert.deepEqual(deviationsFromMean([]), []);
    assert.deepEqual(deviationsFromMean([5]), [0]);
  });

  it("answers NaN deviations when a value is not finite, for the callers' overflow handling", () => {
    assert.ok(deviationsFromMean([1, Number.POSITIVE_INFINITY]).some(Number.isNaN));
  });
});
