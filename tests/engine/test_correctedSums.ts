// Sums of squared and multiplied deviations for data far from 0 against its spread, where the mean is
// rounded to a double, and the statistics built on them (SLOPE, INTERCEPT, FORECAST, TREND, STEYX,
// COVARIANCE, VAR, DEVSQ). Generated cases print their seed; rerun one with SUMS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { correctedSumOfProducts, correctedSumOfSquares } from "../../src/engine/functions/centredDeviations.ts";
import { intercept, mean, rSquared, slope, sumOfSquaredDeviations } from "../../src/engine/functions/analysis-math.ts";
import { forecastLinear, sampleCovariance, standardErrorOfEstimate, trendAt } from "../../src/engine/functions/regression-math.ts";
import { sampleVariance } from "../../src/engine/functions/statistical-math.ts";
import { exactDot } from "../../src/engine/functions/exact-residual-math.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

const EPSILON = 2 ** -53;
// Rounding steps a two-pass sum may take on a sample of this test's size, with room to spare.
const ROUNDINGS_ALLOWED = 16;

const near = (actual: unknown, expected: number, relative: number, label: string): void => {
  assert.equal(typeof actual, "number", label);
  const error = Math.abs(Number(actual) - expected);
  assert.ok(error <= relative * Math.abs(expected), `${label}: ${String(actual)} is not ${expected}`);
};

// y and x from #603: whole numbers near 1E14, exact as doubles.
const ISSUE = {
  ys: [739, 809, 222, 784, 86, 363],
  xs: [100000000000745, 100000000000765, 100000000000644, 100000000000731, 100000000000904, 100000000000539],
};

describe("the corrected sum of products", () => {
  it("is 0 for no deviations and for one", () => {
    assert.equal(correctedSumOfProducts([], []), 0);
    assert.equal(correctedSumOfSquares([0]), 0);
  });

  it("is the plain sum for deviations that already sum to 0", () => {
    assert.equal(correctedSumOfProducts([-2, -1, 3], [1, -4, 3]), -2 + 4 + 9);
    assert.equal(correctedSumOfSquares([-2, -1, 3]), 14);
  });

  it("takes out what deviations about a rounded mean add, leaving the exact sum", () => {
    const center = mean(ISSUE.xs);
    const deviations = ISSUE.xs.map((x) => x - center);
    // Fraction arithmetic gives 225460/3 for these x.
    near(correctedSumOfSquares(deviations), 225460 / 3, EPSILON, "Σ(x − x̄)²");
  });

  it("is never below 0 for values that barely vary, and NaN when a deviation is not finite", () => {
    assert.ok(correctedSumOfProducts([0.05, 0.05, 0.05], [0.05, 0.05, 0.05]) < 0);
    assert.equal(correctedSumOfSquares([0.05, 0.05, 0.05]), 0);
    assert.ok(Number.isNaN(correctedSumOfSquares([1, Number.POSITIVE_INFINITY])));
  });
});

describe("statistics over x far from 0 against its spread (#603)", () => {
  it("answers SLOPE and INTERCEPT as exact arithmetic does", () => {
    near(slope(ISSUE), -0.0964827463851681, 4 * EPSILON, "SLOPE");
    near(intercept(ISSUE), 9648274639086.906, 4 * EPSILON, "INTERCEPT");
  });

  it("answers FORECAST and TREND from the mean's own rounding, not the rounded mean", () => {
    const xs = [-1e15, 1 - 1e15, 1 - 1e15, -1e15, -1e15, 1 - 1e15, -1e15, 1 - 1e15, -1e15, 1 - 1e15, -1e15, -1e15, 1 - 1e15];
    const ys = [0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1];
    // Fraction arithmetic gives -2/21, the sum of a mean and a step each below 1 that nearly cancel, so
    // it is held to a few roundings of 1 rather than of itself.
    const withinRoundingsOfOne = (actual: unknown, label: string): void => near(actual, -2 / 21, (ROUNDINGS_ALLOWED * EPSILON) / (2 / 21), label);
    withinRoundingsOfOne(forecastLinear({ ys, xs }, 2 - 1e15), "FORECAST");
    withinRoundingsOfOne(trendAt(ys, xs, 2 - 1e15, true), "TREND");
    near(forecastLinear(ISSUE, 100000000001000), 473.6134746739998, 8 * EPSILON, "FORECAST at the issue's x");
    // A new x so far from the center that the distance is taken in halves; Fraction arithmetic gives
    // 4625003907713014, and the halved distance itself rounds by about one unit in its last place.
    const farXs = [-1e308, -9.999999999999998e307, -9.999999999999992e307];
    near(forecastLinear({ ys: [0, 1, 2], xs: farXs }, 1e308), 4625003907713014, 4 * EPSILON, "FORECAST across 0 from x near the largest number");
  });

  it("answers VAR.S, DEVSQ and COVARIANCE.S as exact arithmetic does", () => {
    near(sampleVariance(ISSUE.xs), 15030.666666666666, 4 * EPSILON, "VAR.S");
    near(sumOfSquaredDeviations(ISSUE.xs), 225460 / 3, 4 * EPSILON, "DEVSQ");
    near(sampleCovariance(ISSUE), -1450.2, 4 * EPSILON, "COVARIANCE.S");
  });
});

/** Whole numbers: an offset a power of ten from 0, plus a spread a few digits wide. */
function offsetSample(random: Random): { ys: number[]; xs: number[]; at: number } {
  const count = 3 + Math.floor(random() * 12);
  const offset = 10 ** (3 + Math.floor(random() * 13)) * (random() < 0.5 ? -1 : 1);
  const spread = 10 ** Math.floor(random() * 4);
  const draw = (): number => Math.round(random() * spread);
  return {
    ys: Array.from({ length: count }, () => Math.round(random() * 1000)),
    xs: Array.from({ length: count }, () => offset + draw()),
    at: offset + 2 * draw(),
  };
}

const bigintSum = (values: readonly bigint[]): bigint => values.reduce((total, value) => total + value, 0n);

/** n·Σa·b − Σa·Σb over whole numbers: n² times the sum of products of their deviations, exactly. */
const scaledCrossSum = (left: readonly bigint[], right: readonly bigint[]): bigint => {
  const count = BigInt(left.length);
  return count * left.reduce((total, value, index) => total + value * (right[index] ?? 0n), 0n) - bigintSum(left) * bigintSum(right);
};

const bigintMagnitude = (value: bigint): bigint => (value < 0n ? -value : value);

/** n²·Σ|(a − ā)(b − b̄)|, the size a two-pass sum of products rounds against. */
const scaledAbsoluteCrossSum = (left: readonly bigint[], right: readonly bigint[]): bigint => {
  const count = BigInt(left.length);
  const [leftSum, rightSum] = [left.reduce((t, v) => t + v, 0n), right.reduce((t, v) => t + v, 0n)];
  return left.reduce((total, value, index) => total + bigintMagnitude((count * value - leftSum) * (count * (right[index] ?? 0n) - rightSum)), 0n);
};

// Enough fraction bits that the quotient's own rounding is far below the tolerance.
const QUOTIENT_BITS = 128n;
const quotient = (numerator: bigint, denominator: bigint): number => Number((numerator << QUOTIENT_BITS) / denominator) / 2 ** Number(QUOTIENT_BITS);

describe("generated whole numbers far from 0", () => {
  const seed = Number(process.env["SUMS_SEED"] ?? Math.floor(Math.random() * 1e6));
  it(`answer SLOPE, COVARIANCE.S and VAR.S within a few roundings of their exact values (seed ${seed})`, () => {
    const random = seededRandom(seed);
    Array.from({ length: 400 }).forEach((_, round) => {
      const sample = offsetSample(random);
      const [ys, xs] = [sample.ys.map(BigInt), sample.xs.map(BigInt)];
      const [sxy, sxx, absoluteSxy] = [scaledCrossSum(ys, xs), scaledCrossSum(xs, xs), scaledAbsoluteCrossSum(ys, xs)];
      const label = `seed ${seed} round ${round}: ${JSON.stringify(sample)}`;
      if (sxx === 0n) return;
      const count = BigInt(xs.length);
      const within = (actual: unknown, exact: number, scale: number, name: string): void => {
        assert.equal(typeof actual, "number", `${name} ${label}`);
        assert.ok(Math.abs(Number(actual) - exact) <= ROUNDINGS_ALLOWED * EPSILON * scale, `${name} ${String(actual)} vs ${exact}, ${label}`);
      };
      within(slope(sample), quotient(sxy, sxx), quotient(absoluteSxy, sxx), "SLOPE");
      within(sampleCovariance(sample), quotient(sxy, count * (count - 1n)), quotient(absoluteSxy, count * (count - 1n)), "COVARIANCE.S");
      within(sampleVariance(sample.xs), quotient(sxx, count * (count - 1n)), quotient(sxx, count * (count - 1n)), "VAR.S");
    });
  });

  it(`answer RSQ and STEYX as numbers in 0..1 and at least 0 (seed ${seed})`, () => {
    const random = seededRandom(seed + 1);
    Array.from({ length: 100 }).forEach(() => {
      const sample = offsetSample(random);
      const [r2, steyx] = [rSquared(sample), standardErrorOfEstimate(sample)];
      if (typeof r2 === "number") assert.ok(r2 >= 0 && r2 <= 1 + 4 * EPSILON, `RSQ ${r2} ${JSON.stringify(sample)}`);
      if (typeof steyx === "number") assert.ok(steyx >= 0, `STEYX ${steyx} ${JSON.stringify(sample)}`);
    });
  });
});

/** The spacing of doubles at `value`: Dot2 is not rounded once, so it may land a neighbour away from the exact sum. */
const ulpOf = (value: number): number => 2 ** (Math.floor(Math.log2(Math.abs(value))) - 52);

describe("data near 0 against its spread", () => {
  const seed = Number(process.env["SUMS_SEED"] ?? Math.floor(Math.random() * 1e6));
  it(`gives DEVSQ within an ulp of the deviations' sum of squares rounded once, the correction being below its last digit (seed ${seed})`, () => {
    const random = seededRandom(seed);
    Array.from({ length: 400 }).forEach(() => {
      const values = Array.from({ length: 2 + Math.floor(random() * 28) }, () => Math.round((random() * 2000 - 1000) * 100) / 100);
      const center = mean(values);
      const deviations = values.map((value) => value - center);
      const exact = exactDot(deviations, deviations);
      assert.ok(Math.abs(sumOfSquaredDeviations(values) - exact) <= ulpOf(exact), `seed ${seed}: ${JSON.stringify(values)}`);
    });
  });

  it("lands a neighbour from the exact sum where Dot2 does (seed 261907's sample)", () => {
    const values = [958.9, -160.4, -313.3, 956];
    const center = mean(values);
    const deviations = values.map((value) => value - center);
    assert.equal(exactDot(deviations, deviations), 1438045.9000000001);
    assert.equal(sumOfSquaredDeviations(values), 1438045.9);
  });
});
