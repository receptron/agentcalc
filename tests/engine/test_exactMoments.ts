// exactMoments against Python's exact rationals (tests/tools/generate_exact_moments_reference.py): the
// mean must be the very double Python rounds Σv/n to, and the error agree to two roundings, compared as a
// mantissa and exponent so that one below the smallest number still counts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { exactMoments, nearestOfUnits, unitsOf } from "../../src/engine/functions/exactMoments.ts";
import { timesPowerOfTwo } from "../../src/engine/functions/scaledNumber.ts";
import { forTrials, pick } from "./seededRandom.ts";

interface MomentsCase {
  values: string[];
  mean: string;
  error: { mantissa: string; exponent: number } | null;
}

const isMomentsCase = (value: unknown): value is MomentsCase =>
  typeof value === "object" && value !== null && "values" in value && Array.isArray(value.values) && "mean" in value && typeof value.mean === "string";

const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/exact-moments-reference.json", import.meta.url), "utf8"));
const CASES = Array.isArray(parsed) ? parsed.filter(isMomentsCase) : [];
const ERROR_TOLERANCE = 1e-15;

describe("exactMoments against Python's fractions", () => {
  it("reads every case of the fixture", () => {
    assert.ok(CASES.length > 100 && Array.isArray(parsed) && CASES.length === parsed.length);
  });

  it("gives the double nearest the exact mean, and the error to two roundings", () => {
    CASES.forEach(({ values, mean, error }) => {
      const moments = exactMoments(values.map(Number));
      const label = values.join(",");
      assert.ok(moments.mean === Number(mean), `${label}: ${moments.mean} vs ${mean}`);
      if (error === null) return assert.equal(moments.scaledError, 0, label);
      const mantissa = timesPowerOfTwo(moments.scaledError, moments.exponent - error.exponent);
      assert.ok(Math.abs(mantissa - Number(error.mantissa)) <= ERROR_TOLERANCE * Number(error.mantissa), `${label}: ${mantissa} vs ${error.mantissa}`);
    });
  });
});

describe("units of the smallest number", () => {
  it("reads a double as the whole number of 2^−1074 it is, and rounds a quotient of them once", () => {
    assert.equal(unitsOf(Number.MIN_VALUE), 1n);
    assert.equal(unitsOf(-3 * Number.MIN_VALUE), -3n);
    assert.equal(unitsOf(1), 1n << 1074n);
    assert.equal(unitsOf(0), 0n);
    assert.equal(nearestOfUnits(1n << 1074n, 3n), 1 / 3);
    assert.equal(nearestOfUnits(5n, 2n), 2 * Number.MIN_VALUE);
    assert.equal(nearestOfUnits(7n, 2n), 4 * Number.MIN_VALUE);
    assert.equal(nearestOfUnits(-1n, 3n), -0);
  });
});

const baseSeed = Number(process.env["EXACT_MOMENTS_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 50;

describe(`generated samples (seed ${baseSeed}; rerun with EXACT_MOMENTS_SEED=${baseSeed})`, () => {
  it("gives whole numbers whose sum is exact as a double the mean one division rounds, and round-trips units", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const scale = 10 ** pick(random, [0, 8, 14]);
      const values = Array.from({ length: 2 + Math.floor(random() * 40) }, () => Math.round((random() * 2 - 1) * scale));
      const sum = values.reduce((total, value) => total + value, 0);
      assert.equal(exactMoments(values).mean, sum / values.length, JSON.stringify(values));
      values.forEach((value) => assert.equal(nearestOfUnits(unitsOf(value), 1n), value + 0, String(value)));
    });
  });
});
