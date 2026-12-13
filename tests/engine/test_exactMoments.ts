// exactMoments and exactRational against Python's exact rationals and decimals
// (tests/tools/generate_exact_moments_reference.py): the mean and its standard error must be the very
// doubles Python rounds the exact values to.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { exactMoments, unitsRoot, unitsValue } from "../../src/engine/functions/exactMoments.ts";
import { integerRoot, nearestOf, nearestRootOf, ratio, unitsOf, UNIT_EXPONENT } from "../../src/engine/functions/exactRational.ts";
import { forTrials, pick } from "./seededRandom.ts";

interface MomentsCase {
  values: string[];
  mean: string;
  error: string;
}

const isMomentsCase = (value: unknown): value is MomentsCase =>
  typeof value === "object" &&
  value !== null &&
  "values" in value &&
  Array.isArray(value.values) &&
  "mean" in value &&
  typeof value.mean === "string" &&
  "error" in value &&
  typeof value.error === "string";

const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/exact-moments-reference.json", import.meta.url), "utf8"));
const CASES = Array.isArray(parsed) ? parsed.filter(isMomentsCase) : [];

describe("exactMoments against Python's fractions and decimals", () => {
  it("reads every case of the fixture", () => {
    assert.ok(CASES.length > 100 && Array.isArray(parsed) && CASES.length === parsed.length);
  });

  it("gives the doubles nearest the exact mean and the exact standard error", () => {
    CASES.forEach(({ values, mean, error }) => {
      const moments = exactMoments(values.map(Number));
      const label = values.join(",");
      assert.equal(unitsValue(moments.mean), Number(mean), `${label}: mean`);
      assert.equal(unitsRoot(moments.meanVariance), Number(error), `${label}: error`);
    });
  });
});

describe("rounding a rational once", () => {
  it("reads a double as the whole number of 2^−1074 it is", () => {
    assert.equal(unitsOf(Number.MIN_VALUE), 1n);
    assert.equal(unitsOf(-3 * Number.MIN_VALUE), -3n);
    assert.equal(unitsOf(1), 1n << 1074n);
    assert.equal(unitsOf(0), 0n);
  });

  it("rounds a quotient and a square root to the nearest double, ties to even, past the largest to infinity", () => {
    assert.equal(nearestOf(ratio(1n << 1074n, 3n), UNIT_EXPONENT), 1 / 3);
    assert.equal(nearestOf(ratio(5n, 2n), UNIT_EXPONENT), 2 * Number.MIN_VALUE);
    assert.equal(nearestOf(ratio(7n, 2n), UNIT_EXPONENT), 4 * Number.MIN_VALUE);
    assert.equal(nearestOf(ratio(-1n, 3n), UNIT_EXPONENT), -0);
    assert.equal(nearestOf(ratio(1n, 10n), 0), 0.1);
    const largest = unitsOf(Number.MAX_VALUE);
    const halfSpacing = 1n << 2044n;
    assert.equal(nearestOf(ratio(largest + halfSpacing - 1n, 1n), UNIT_EXPONENT), Number.MAX_VALUE);
    assert.equal(nearestOf(ratio(largest + halfSpacing, 1n), UNIT_EXPONENT), Number.POSITIVE_INFINITY);
    assert.equal(nearestRootOf(ratio(2n, 1n), 0), Math.SQRT2);
    assert.equal(nearestRootOf(ratio(9n, 4n), 0), 1.5);
    assert.equal(nearestRootOf(ratio(1n, 1n), UNIT_EXPONENT), Number.MIN_VALUE);
    assert.equal(nearestRootOf(ratio(9n, 4n), UNIT_EXPONENT), 2 * Number.MIN_VALUE);
    assert.equal(nearestRootOf(ratio(25n, 4n), UNIT_EXPONENT), 2 * Number.MIN_VALUE);
  });
});

const baseSeed = Number(process.env["EXACT_MOMENTS_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 50;

describe(`generated values (seed ${baseSeed}; rerun with EXACT_MOMENTS_SEED=${baseSeed})`, () => {
  it("gives whole numbers whose sum is exact as a double the mean one division rounds, and Math.sqrt's roots", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const scale = 10 ** pick(random, [0, 8, 14]);
      const values = Array.from({ length: 2 + Math.floor(random() * 40) }, () => Math.round((random() * 2 - 1) * scale));
      const sum = values.reduce((total, value) => total + value, 0);
      assert.equal(unitsValue(exactMoments(values).mean), sum / values.length, JSON.stringify(values));
      values.forEach((value) => assert.equal(nearestOf(ratio(unitsOf(value), 1n), UNIT_EXPONENT), value + 0, String(value)));
      const square = Math.abs(values[0] ?? 0);
      assert.equal(nearestRootOf(ratio(BigInt(square), 1n), 0), Math.sqrt(square), String(square));
      assert.equal(integerRoot(BigInt(square) * BigInt(square)), BigInt(square), String(square));
    });
  });
});
