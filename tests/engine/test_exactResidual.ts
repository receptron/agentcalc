// sumOfProducts, scaledSumOfProducts and exactResidual against the exact dyadic oracle (exactDyadic.ts), which shares no
// code with the engine. Generated cases print their seed; rerun one with EXACT_RESIDUAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { atMost, distance, dyadicOf, exactSumOfProducts, roundedToDouble } from "./exactDyadic.ts";
import { anyDouble, forTrials } from "./seededRandom.ts";
import { exactDot, exactResidual, exactSum, scaledSumOfProducts, sumOfProducts } from "../../src/engine/functions/exact-residual-math.ts";

const SEED = Number(process.env["EXACT_RESIDUAL_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;

/** start + Σ uₖ·vₖ exactly, then rounded once: what sumOfProducts must answer. */
const oracle = (start: number, u: number[], v: number[]): number => roundedToDouble(exactSumOfProducts(start, u, v));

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

  it("rounds a subnormal answer once, where rounding to 53 bits first would leave a false tie", () => {
    // (2^15 + 1)·2^-1075 + 2^-1200 lies just above a tie between two subnormal numbers.
    const [u, v] = [
      [(2 ** 15 + 1) * 2 ** -600, 2 ** -600],
      [2 ** -475, 2 ** -600],
    ];
    assert.equal(sumOfProducts(0, u, v), 16385 * 2 ** -1074);
    assert.equal(sumOfProducts(0, u, v), oracle(0, u, v));
  });

  it("keeps products below the smallest number, and sums products past the largest that cancel", () => {
    const half = 2 ** -538;
    assert.equal(sumOfProducts(0, [half, half], [half * 2, half * 2]), Number.MIN_VALUE);
    assert.equal(sumOfProducts(0, [1.9, 1.9], [1.3e308, -1e308]), oracle(0, [1.9, 1.9], [1.3e308, -1e308]));
    assert.equal(sumOfProducts(0, [1, -1, 1e-159], [9e307, 9e307, 1e-159]), oracle(0, [1, -1, 1e-159], [9e307, 9e307, 1e-159]));
    assert.equal(exactResidual([[1e-162, 1e-162]], [0], [1e-162, 1e-162])[0], oracle(0, [1e-162, 1e-162], [-1e-162, -1e-162]));
  });

  it("rounds once when the sum rounds to the smallest normal from a tie on the subnormal grid", () => {
    const [u, v] = [
      [2 ** -500, -5 * 2 ** -500],
      [2 ** -522, 2 ** -577],
    ];
    assert.equal(sumOfProducts(0, u, v), 2 ** -1022 - Number.MIN_VALUE);
    assert.equal(sumOfProducts(0, u, v), oracle(0, u, v));
  });

  it("keeps the small term of a sum that cancels", () => {
    assert.equal(exactSum([1e20, 1, -1e20]), 1);
    assert.equal(exactSum([1e60, 1e30, 1, -1e30, -1e60]), 1);
    // A tie between the two nearest doubles is broken by the terms below it, as math.fsum breaks it.
    assert.equal(exactSum([1, 2 ** -53, 2 ** -200]), 1 + 2 ** -52);
    assert.equal(exactSum([1, 2 ** -53, -(2 ** -200)]), 1);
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

/** Whether scaledSumOfProducts lies within half a unit in its last place of the exact start + Σ u·v. */
function roundedOnce(start: number, u: number[], v: number[]): boolean {
  const exact = exactSumOfProducts(start, u, v);
  const { mantissa, exponent } = scaledSumOfProducts(start, u, v);
  if (exact.integer === 0n) return mantissa === 0;
  const answer = dyadicOf(mantissa);
  const top = Math.floor(Math.log2(Math.abs(mantissa))) + exponent;
  return atMost(distance({ integer: answer.integer, power: answer.power + exponent }, exact), { integer: 1n, power: top - 53 });
}

describe(`scaledSumOfProducts (seed ${SEED})`, () => {
  it("rounds start + Σ u·v once to 53 bits, with no limit of range on the answer", () =>
    forTrials(SEED, TRIALS, (random) => {
      const length = 1 + Math.floor(random() * 6);
      const [u, v] = [0, 1].map(() => Array.from({ length }, () => anyDouble(random, 1000)));
      const start = random() < 0.5 ? 0 : anyDouble(random, 1000);
      assert.ok(roundedOnce(start, u ?? [], v ?? []), `seed ${SEED}`);
    }));

  it("keeps an answer past either end of the number range, and cancels to an exact 0", () => {
    assert.ok(roundedOnce(0, [1e300], [1e300]));
    assert.ok(scaledSumOfProducts(0, [1e300], [1e300]).exponent > 1900);
    assert.ok(roundedOnce(0, [1e-200, 1e-200], [1e-200, 1e-200]));
    assert.ok(roundedOnce(1, [1e300, -1e300], [1e300, 1e300]));
    assert.deepEqual(scaledSumOfProducts(0, [1, -1], [5, 5]), { mantissa: 0, exponent: 0 });
  });
});
