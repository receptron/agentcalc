// sumOfProducts, exactResidual and lowersResidual against the exact dyadic oracle (exactDyadic.ts), which shares no
// code with the engine. Generated cases print their seed; rerun one with EXACT_RESIDUAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dyadicOf, exactSum as dyadicSum, roundedToDouble, type Dyadic } from "./exactDyadic.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { exactDot, exactResidual, exactSum, lowersResidual, sumOfProducts } from "../../src/engine/functions/exact-residual-math.ts";

const SEED = Number(process.env["EXACT_RESIDUAL_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;

const product = (left: number, right: number): Dyadic => {
  const [u, v] = [dyadicOf(left), dyadicOf(right)];
  return { integer: u.integer * v.integer, power: u.power + v.power };
};

/** start + Σ uₖ·vₖ exactly, then rounded once: what sumOfProducts must answer. */
const oracle = (start: number, u: number[], v: number[]): number =>
  roundedToDouble(u.reduce((acc, entry, at) => dyadicSum(acc, product(entry, v[at] ?? 0)), dyadicOf(start)));

/** A double of random sign, mantissa and exponent within ±spread. */
const anyDouble = (random: Random, spread: number): number => (random() < 0.5 ? -1 : 1) * (1 + random()) * 2 ** Math.floor((random() * 2 - 1) * spread);

describe(`sumOfProducts (seed ${SEED})`, () => {
  it("rounds start + Σ u·v once, however the terms cancel, from the bottom of the number range to the top", () =>
    forTrials(SEED, TRIALS, (random) => {
      const length = 1 + Math.floor(random() * 6);
      // Exponents to ±520 put products from 2^-1040 to 2^1040: past both ends of the range, yet their sums need not be.
      const [u, v] = [0, 1].map(() => Array.from({ length }, () => anyDouble(random, 520)));
      const near = (u ?? []).reduce((acc, entry, at) => acc + entry * (v?.[at] ?? 0), 0);
      const start = Number.isFinite(near) && random() < 0.7 ? -near * (1 + (random() - 0.5) * 2 ** -40) : anyDouble(random, 1000);
      const expected = oracle(start, u ?? [], v ?? []);
      const got = sumOfProducts(start, u ?? [], v ?? []);
      assert.equal(got, expected, `seed ${SEED}`);
    }));

  it("keeps products below the smallest number, and sums products past the largest that cancel", () => {
    const half = 2 ** -538;
    assert.equal(sumOfProducts(0, [half, half], [half * 2, half * 2]), Number.MIN_VALUE);
    assert.equal(sumOfProducts(0, [1.9, 1.9], [1.3e308, -1e308]), oracle(0, [1.9, 1.9], [1.3e308, -1e308]));
    assert.equal(sumOfProducts(0, [1, -1, 1e-159], [9e307, 9e307, 1e-159]), oracle(0, [1, -1, 1e-159], [9e307, 9e307, 1e-159]));
    assert.equal(exactResidual([[1e-162, 1e-162]], [0], [1e-162, 1e-162])[0], oracle(0, [1e-162, 1e-162], [-1e-162, -1e-162]));
  });

  it("keeps the small term of a sum that cancels", () => {
    assert.equal(exactSum([1e20, 1, -1e20]), 1);
    assert.equal(exactSum([1e60, 1e30, 1, -1e30, -1e60]), 1);
    // A tie between the two nearest doubles is broken by the terms below it, as math.fsum breaks it.
    assert.equal(exactSum([1, 2 ** -53, 2 ** -105]), 1 + 2 ** -52);
    assert.equal(exactSum([1, 2 ** -53, -(2 ** -105)]), 1);
    assert.equal(exactSum([1, 2 ** -53]), 1);
    assert.deepEqual(exactResidual([[1, 1, -1]], [2], [1e20, 1, 1e20]), [1]);
    assert.equal(exactDot([1e-16], [1e16]), oracle(0, [1e-16], [1e16]));
  });

  it("answers start for no terms, 0 for an empty sum, and the plain sum when a value is not finite", () => {
    assert.equal(sumOfProducts(3, [], []), 3);
    assert.equal(exactSum([]), 0);
    assert.deepEqual(exactResidual([[]], [3], []), [3]);
    assert.equal(sumOfProducts(0, [Infinity], [2]), Infinity);
    assert.ok(Number.isNaN(sumOfProducts(0, [Number.NaN], [2])));
    assert.equal(sumOfProducts(0, [1e200], [1e200]), Infinity);
  });
});

describe(`lowersResidual (seed ${SEED})`, () => {
  it("agrees with the exact change in ‖y − A·x‖² wherever that change is well past rounding", () =>
    forTrials(SEED, TRIALS, (random) => {
      const [rows, columns] = [1 + Math.floor(random() * 4), 1 + Math.floor(random() * 3)];
      const a = Array.from({ length: rows }, () => Array.from({ length: columns }, () => anyDouble(random, 20)));
      const residual = Array.from({ length: rows }, () => anyDouble(random, 20));
      const [from, to] = [0, 1].map(() => Array.from({ length: columns }, () => anyDouble(random, 20)));
      const moved = a.map((row) => oracle(0, [...row, ...row], [...(to ?? []), ...(from ?? []).map((value) => -value)]));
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

  it("refuses a step that raises the residual or leaves it unchanged", () => {
    assert.equal(lowersResidual([[1]], [1], [0], [3]), false);
    assert.equal(lowersResidual([[1]], [1], [0], [2]), false);
    assert.equal(lowersResidual([[0]], [1], [0], [1]), false);
    assert.equal(lowersResidual([], [], [], []), false);
  });
});
