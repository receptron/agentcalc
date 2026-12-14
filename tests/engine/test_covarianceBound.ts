// The start test CCA applies: a compensated sum, and a covariance judged against what rounding in its inputs could
// leave, both ways. Generated vectors print their seed; rerun them with COVARIANCE_BOUND_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { compensatedSum, covariancePastRounding } from "../../src/engine/functions/covarianceBound.ts";
import { forTrials, type Random } from "./seededRandom.ts";

const HUGE = 1e100;
const TRIALS = 300;
const MAX_HALF_LENGTH = 50;
const INTEGER_RANGE = 1000;
const LARGE = 2 ** 40;
const REPEATS = 4096;

describe("compensatedSum", () => {
  it("answers 0 for nothing, and keeps what a plain sum loses", () => {
    assert.equal(compensatedSum([]), 0);
    assert.equal(compensatedSum([HUGE, 1, -HUGE]), 1);
    assert.equal(compensatedSum([2 ** 53, 1, 1]), 2 ** 53 + 2);
  });

  it("answers NaN or Infinity for non-finite values, as a plain sum does", () => {
    assert.ok(Number.isNaN(compensatedSum([1, Number.NaN])));
    assert.ok(!Number.isFinite(compensatedSum([1, Number.POSITIVE_INFINITY])));
  });
});

describe("covariancePastRounding at the edges", () => {
  it("answers false for zero weights, an empty start, and an exactly orthogonal start", () => {
    assert.equal(covariancePastRounding([[1, -1, 1]], [0], [1, 2, 3]), false);
    assert.equal(covariancePastRounding([[]], [1], []), false);
    assert.equal(covariancePastRounding([[-1, 0, 1]], [1], [1, -2, 1]), false);
  });

  it("answers false where large products cancel exactly, and for a non-finite magnitude", () => {
    assert.equal(covariancePastRounding([[1, 1, -1, 1, -1, 1, -1, -1]], [1], [1e20, 1, -1, -1e20, 1, -1, 0, 0]), false);
    assert.equal(covariancePastRounding([[1, -1]], [Number.POSITIVE_INFINITY], [1, 2]), false);
  });

  it("answers true for a covariance far below the products, however many rows repeat it", () => {
    const rows = [
      [1, LARGE + 1],
      [-1, LARGE - 1],
      [1, -LARGE + 1],
      [-1, -LARGE - 1],
    ];
    const repeated = Array.from({ length: REPEATS }, () => rows).flat();
    const column = (table: number[][], index: number): number[] => table.map((row) => row[index] ?? 0);
    assert.equal(covariancePastRounding([column(rows, 0)], [1], column(rows, 1)), true);
    assert.equal(covariancePastRounding([column(repeated, 0)], [1], column(repeated, 1)), true);
  });
});

const baseSeed = Number(process.env["COVARIANCE_BOUND_SEED"] ?? Date.now() % 1_000_000);

const integerOf = (random: Random): number => Math.round((random() * 2 - 1) * INTEGER_RANGE);

describe(`generated vectors (seed ${baseSeed}; rerun with COVARIANCE_BOUND_SEED=${baseSeed})`, () => {
  it("sums integers exactly, and judges a start built perpendicular as no covariance", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const half = 1 + Math.floor(random() * MAX_HALF_LENGTH);
      const pairs = Array.from({ length: half }, () => [integerOf(random), integerOf(random)]);
      const x = pairs.flat();
      const perpendicular = pairs.flatMap(([a, b]) => [-(b ?? 0), a ?? 0]);
      assert.equal(
        compensatedSum(x),
        x.reduce((sum, value) => sum + value, 0),
      );
      assert.equal(covariancePastRounding([x], [1], perpendicular), false);
      if (x.some((value) => value !== 0)) assert.equal(covariancePastRounding([x], [1], x), true);
    });
  });
});
