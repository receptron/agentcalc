// Sums carried with their own exponent: the plain sum to the last digit where it is a normal number, finite where
// the plain sum would overflow, and not lost where it would underflow. Generated terms print their seed; rerun them
// with SCALED_SUM_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { plainValue } from "../../src/engine/functions/scaledNumber.ts";
import { scaledAdd, scaledRatio, scaledSum } from "../../src/engine/functions/scaledSum.ts";
import { forTrials, type Random } from "./seededRandom.ts";

const LARGE = 1e308;
const SMALLEST = 2 ** -1074;
const SMALLEST_MULTIPLE = 4096;
// The smallest number over this rounds to 4.5 of it in the mantissas, then to 4, where the plain quotient gives 5.
const SUBNORMAL_DIVISOR = 2 / 9;
const ROUNDING_TERMS = 21;
const SUBNORMAL_ROUNDING_TERMS = 39;
const STOP_RATIO_INVERSE = 10_000;
const TRIALS = 500;
const MAX_TERMS = 20;
// Terms between 2^-EXPONENT_SPAN and 2^EXPONENT_SPAN, so that no plain sum leaves the normal numbers.
const EXPONENT_SPAN = 100;

describe("scaledSum, scaledAdd and scaledRatio at the edges", () => {
  it("answers 0 for no terms and for zeros", () => {
    assert.deepEqual(scaledSum([]), { mantissa: 0, exponent: 0 });
    assert.equal(plainValue(scaledSum([0, 0, 0])), 0);
  });

  it("keeps a sum finite where the plain sum overflows, and divides it back", () => {
    const sum = scaledSum([LARGE, LARGE, LARGE]);
    assert.ok(Number.isFinite(sum.mantissa));
    assert.equal(plainValue(sum), Number.POSITIVE_INFINITY);
    assert.equal(scaledRatio(sum, scaledSum([LARGE])), 3);
  });

  it("keeps the smallest numbers and a term far below a large one", () => {
    assert.equal(plainValue(scaledSum([SMALLEST, SMALLEST, SMALLEST, SMALLEST])), 4 * SMALLEST);
    const tiny = scaledSum([2 ** -55]);
    const huge = scaledSum([2 ** 1000]);
    assert.equal(scaledRatio(tiny, scaledSum([2 ** -56])), 2);
    assert.equal(scaledRatio(scaledAdd(huge, tiny), huge), 1);
    assert.equal(scaledRatio(tiny, huge), 2 ** -1055);
  });

  it("answers a subnormal ratio within one of the smallest numbers, where its mantissas' quotient rounds first", () => {
    const ratio = scaledRatio(scaledSum([SMALLEST]), scaledSum([SUBNORMAL_DIVISOR]));
    assert.ok(Math.abs(ratio - SMALLEST / SUBNORMAL_DIVISOR) <= SMALLEST, String(ratio));
  });

  it("answers Infinity for a ratio past the largest number, 0 below the smallest, and NaN for 0 / 0", () => {
    assert.equal(scaledRatio(scaledSum([2 ** 1000]), scaledSum([2 ** -1000])), Number.POSITIVE_INFINITY);
    assert.equal(scaledRatio(scaledSum([2 ** -1000]), scaledSum([2 ** 1000])), 0);
    assert.ok(Number.isNaN(scaledRatio(scaledSum([]), scaledSum([0]))));
  });

  it("adds a zero sum as nothing, on either side, keeping the other's exponent", () => {
    const sum = scaledSum([3, 5]);
    assert.equal(plainValue(scaledAdd(sum, scaledSum([]))), 8);
    assert.equal(plainValue(scaledAdd(scaledSum([]), sum)), 8);
    const smallest = scaledAdd(scaledSum([SMALLEST]), scaledSum([0]));
    assert.deepEqual(smallest, scaledSum([SMALLEST]));
    const larger = scaledAdd(scaledSum([SMALLEST_MULTIPLE * SMALLEST]), scaledSum([SMALLEST_MULTIPLE * SMALLEST]));
    assert.equal(scaledRatio(smallest, larger), 1 / (2 * SMALLEST_MULTIPLE));
  });
});

describe("scaledSum and scaledRatio rounding near the largest number", () => {
  it("gives a finite sum to the last digit of the plain sum where scaling would round it differently", () => {
    const terms = [1.5 * 2 ** -110, ...Array.from({ length: ROUNDING_TERMS }, (_, i) => 2 ** (-57 + 53 * i))];
    const plain = terms.reduce((sum, term) => sum + term, 0);
    assert.equal(plain, 2 ** 1003 * (1 + Number.EPSILON));
    assert.equal(plainValue(scaledSum(terms)), plain);
    const first = scaledSum([STOP_RATIO_INVERSE * 2 ** 1003]);
    assert.ok(scaledRatio(scaledSum(terms), first) > 1 / STOP_RATIO_INVERSE);
  });

  it("rounds an overflowing sum as the same terms halved, keeping the stopping comparison", () => {
    const terms = [1.5 * 2 ** -90, ...Array.from({ length: ROUNDING_TERMS }, (_, i) => 2 ** (-37 + 53 * i)), 2 ** 1023 * (1 + Number.EPSILON)];
    const current = (1 / STOP_RATIO_INVERSE + 2 ** -66) * 2 ** 1023;
    const ratioOf = (scale: number): number => scaledRatio(scaledSum([current * scale, current * scale]), scaledSum(terms.map((term) => term * scale)));
    assert.equal(ratioOf(1), ratioOf(1 / 2));
    assert.ok(ratioOf(1 / 2) <= 1 / STOP_RATIO_INVERSE);
  });

  it("keeps an overflowing sum's subnormal first term, which halving the terms would round away", () => {
    const terms = [
      2 ** -1044 + SMALLEST,
      ...Array.from({ length: SUBNORMAL_ROUNDING_TERMS }, (_, i) => 2 ** (-991 + 53 * i)),
      2 ** 1023 * (1 + Number.EPSILON),
    ];
    const largest = scaledSum([2 ** 1023]);
    assert.equal(scaledRatio(scaledSum(terms), largest), 2 * (1 + Number.EPSILON));
    assert.equal(scaledRatio(scaledSum(terms.map((term) => term / 2)), largest), 1);
  });

  it("divides a scaled sum by a plain one near the largest number to the last digit", () => {
    const numerator = scaledSum([2 ** 1023, 2 ** 1023]);
    assert.equal(scaledRatio(numerator, scaledSum([1.5 * 2 ** 1023])), 4 / 3);
  });

  it("adds two sums whose plain sum overflows, keeping it finite", () => {
    const sum = scaledAdd(scaledSum([LARGE]), scaledSum([LARGE]));
    assert.ok(Number.isFinite(sum.mantissa));
    assert.equal(scaledRatio(sum, scaledSum([LARGE])), 2);
  });
});

const baseSeed = Number(process.env["SCALED_SUM_SEED"] ?? Date.now() % 1_000_000);

const termsOf = (random: Random): number[] =>
  Array.from({ length: Math.floor(random() * MAX_TERMS) }, () => random() * 2 ** Math.round((random() * 2 - 1) * EXPONENT_SPAN));

describe(`generated terms (seed ${baseSeed}; rerun with SCALED_SUM_SEED=${baseSeed})`, () => {
  it("gives the plain sum, sum of sums and (normal) ratio to the last digit", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const left = termsOf(random);
      const right = termsOf(random);
      const plainLeft = left.reduce((sum, term) => sum + term, 0);
      const plainRight = right.reduce((sum, term) => sum + term, 0);
      assert.equal(plainValue(scaledSum(left)), plainLeft);
      assert.equal(plainValue(scaledAdd(scaledSum(left), scaledSum(right))), plainLeft + plainRight);
      if (plainRight !== 0) assert.equal(scaledRatio(scaledSum(left), scaledSum(right)), plainLeft / plainRight);
    });
  });
});
