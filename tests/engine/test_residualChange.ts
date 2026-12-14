// lowersResidual and residualNorm, worked on scaled numbers, against the exact dyadic oracle (exactDyadic.ts). Generated
// cases print their seed; rerun one with RESIDUAL_CHANGE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { exactSum, exactSumOfProducts, roundedToDouble, type Dyadic } from "./exactDyadic.ts";
import { anyDouble, forTrials } from "./seededRandom.ts";
import { residualChangeSign } from "../../src/engine/functions/dyadic-sum-math.ts";
import { lowersResidual, residualNorm } from "../../src/engine/functions/residual-change-math.ts";

const SEED = Number(process.env["RESIDUAL_CHANGE_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;

describe(`lowersResidual (seed ${SEED})`, () => {
  it("agrees with the exact change in ‖y − A·x‖² wherever that change is well past rounding", () =>
    forTrials(SEED, TRIALS, (random) => {
      const [rows, columns] = [1 + Math.floor(random() * 4), 1 + Math.floor(random() * 3)];
      const a = Array.from({ length: rows }, () => Array.from({ length: columns }, () => anyDouble(random, 20)));
      const residual = Array.from({ length: rows }, () => anyDouble(random, 20));
      const [from, to] = [0, 1].map(() => Array.from({ length: columns }, () => anyDouble(random, 20)));
      const moved = a.map((row) => roundedToDouble(exactSumOfProducts(0, [...row, ...row], [...(to ?? []), ...(from ?? []).map((value) => -value)])));
      const change = moved.reduce((acc, value, at) => acc + value * (value - 2 * (residual[at] ?? 0)), 0);
      const scale = moved.reduce((acc, value, at) => acc + Math.abs(value) * (Math.abs(value) + Math.abs(residual[at] ?? 0)), 0);
      if (Math.abs(change) < 1e-6 * scale) return;
      assert.equal(lowersResidual(a, residual, from ?? [], to ?? []), change < 0, `seed ${SEED}`);
    }));

  it("sees a gain hidden under a large residual, or beside a far larger unchanged entry", () => {
    // From x = 1 to 2 with y = 1E20: both residuals round to 1E20.
    assert.equal(lowersResidual([[1]], [1e20 - 1], [1], [2]), true);
    assert.equal(lowersResidual([[0], [1], [0]], [1e16, 1, 1e9], [0], [1]), true);
    assert.equal(lowersResidual([[1e100], [0]], [1e-100, 1e300], [0], [1e-200]), true);
    assert.equal(lowersResidual([[1e-200]], [1e-200], [0], [1]), true);
  });

  it("refuses a step whose gain lies within rounding, and takes one just past it", () => {
    // A·d = 2 − 2^-51 against r = 1: the change −(2 − 2^-51)·2^-51 is below the residual's own rounding.
    assert.equal(lowersResidual([[1]], [1], [0], [2 - 2 ** -51]), false);
    // A·d = 2 − 2^-30: the change is about −2^-28, well past it.
    assert.equal(lowersResidual([[1]], [1], [0], [2 - 2 ** -30]), true);
  });

  it("refuses a step that raises the residual or leaves it unchanged", () => {
    assert.equal(lowersResidual([[1]], [1], [0], [3]), false);
    assert.equal(lowersResidual([[1]], [1], [0], [2]), false);
    assert.equal(lowersResidual([[0]], [1], [0], [1]), false);
    assert.equal(lowersResidual([], [], [], []), false);
  });

  it("judges a step too small or too large for A·d to be a double", () => {
    // A·d = 1E-220 against r = 1E150; A·d = 1.92E308 for a finite residual.
    assert.equal(lowersResidual([[1e-120]], [1e150 - 1e-220], [1e-100], [2e-100]), true);
    assert.equal(lowersResidual([[2], [1]], [1.6e308, 1.6e308], [0], [9.6e307]), true);
    assert.equal(lowersResidual([[2], [1]], [-1.6e308, -1.6e308], [0], [9.6e307]), false);
  });

  it("answers false for a value that is not finite", () => {
    assert.equal(lowersResidual([[Number.NaN]], [1], [0], [1]), false);
    assert.equal(lowersResidual([[1]], [Infinity], [0], [1]), false);
  });
});

describe(`residualNorm (seed ${SEED})`, () => {
  it("matches the norm of the exact residual", () =>
    forTrials(SEED, TRIALS, (random) => {
      const [rows, columns] = [1 + Math.floor(random() * 4), 1 + Math.floor(random() * 3)];
      const a = Array.from({ length: rows }, () => Array.from({ length: columns }, () => anyDouble(random, 100)));
      const x = Array.from({ length: columns }, () => anyDouble(random, 100));
      const y = Array.from({ length: rows }, () => anyDouble(random, 100));
      const entries = y.map((value, row) =>
        roundedToDouble(
          exactSumOfProducts(
            value,
            a[row] ?? [],
            x.map((each) => -each),
          ),
        ),
      );
      const expected = Math.hypot(...entries);
      assert.ok(Math.abs(residualNorm(a, y, x) - expected) <= 4 * Number.EPSILON * expected, `seed ${SEED}`);
    }));

  it("adds entries below the smallest number into a norm that is not", () => {
    const tiny = 1.5e-162;
    assert.equal(residualNorm([[tiny], [tiny], [tiny], [tiny]], [0, 0, 0, 0], [tiny]), Number.MIN_VALUE);
  });

  it("sums the squares exactly, so the order of the rows cannot round the norm past the largest number", () => {
    const rows = [1.797693134862315e308, ...Array.from({ length: 10 }, () => 1.4e300)];
    const a = rows.map(() => [0]);
    const forward = residualNorm(a, rows, [0]);
    assert.ok(Number.isFinite(forward), String(forward));
    assert.equal(residualNorm(a, [...rows].reverse(), [0]), forward);
  });

  it("answers 0 for an exact fit and Infinity past the largest number", () => {
    assert.equal(residualNorm([[1]], [2], [2]), 0);
    assert.equal(residualNorm([], [], []), 0);
    assert.equal(residualNorm([[1], [1]], [1.5e308, 1.5e308], [0]), Infinity);
  });
});

const squaredResidual = (a: number[][], y: number[], x: number[], sign: bigint): Dyadic[] =>
  a.map((row, at) => {
    const entry = exactSumOfProducts(
      y[at] ?? 0,
      row,
      x.map((value) => -value),
    );
    return { integer: sign * entry.integer * entry.integer, power: 2 * entry.power };
  });

/** x nudged by a few units in its last places, or held, so that the change in the residual is often within rounding. */
const nudged = (random: () => number, x: number[]): number[] =>
  x.map((value) => (random() < 0.3 ? value : value * (1 + (random() < 0.5 ? -1 : 1) * Math.ceil(random() * 4) * Number.EPSILON)));

describe(`residualChangeSign (seed ${SEED})`, () => {
  it("is the sign of the exact change in ‖y − A·x‖², however small beside the terms", () =>
    forTrials(SEED, TRIALS, (random) => {
      const [rows, columns] = [1 + Math.floor(random() * 4), 1 + Math.floor(random() * 3)];
      const a = Array.from({ length: rows }, () => Array.from({ length: columns }, () => anyDouble(random, 60)));
      const y = Array.from({ length: rows }, () => anyDouble(random, 60));
      const from = Array.from({ length: columns }, () => anyDouble(random, 60));
      const to = nudged(random, from);
      const change = [...squaredResidual(a, y, to, 1n), ...squaredResidual(a, y, from, -1n)].reduce(exactSum, { integer: 0n, power: 0 });
      const expected = change.integer < 0n ? -1 : change.integer > 0n ? 1 : 0;
      assert.equal(residualChangeSign(a, y, from, to), expected, `seed ${SEED}`);
    }));

  it("tells a gain far below the residual's rounding, and its absence", () => {
    // ‖1E20 − x‖² falls by about 2E20 from x = 1 to 2, below the last place of 1E40.
    assert.equal(residualChangeSign([[1]], [1e20], [1], [2]), -1);
    assert.equal(residualChangeSign([[1]], [1e20], [2], [1]), 1);
    assert.equal(residualChangeSign([[1], [1]], [1, -1], [0.5], [-0.5]), 0);
    assert.equal(residualChangeSign([], [], [], []), 0);
  });

  it("works with entries and products past either end of the number range", () => {
    assert.equal(residualChangeSign([[1e300]], [1e300], [0], [1]), -1);
    assert.equal(residualChangeSign([[1e-300]], [Number.MIN_VALUE], [0], [-1e-300]), 1);
    assert.equal(residualChangeSign([[2 ** -600]], [2 ** -1000], [0], [2 ** -400]), -1);
  });
});
