// Regression and correlation over data far from 1 answer as over data near 1. The generated check
// multiplies small data by powers of two past the safe range and expects each statistic to be
// exactly the small data's, multiplied back by the powers as the statistic scales: a power of two
// multiplies exactly, and into the subnormal numbers rounds once (held to the oracle in exactDyadic.ts).
// Rerun with PAIR_SCALE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { headroomExponent, losslessNearOneExponent, nearOneExponent, pairScaled, scaleExponent } from "../../src/engine/functions/pairScale.ts";
import { timesPowerOfTwo } from "../../src/engine/functions/scaledNumber.ts";
import type { NumericPairs } from "../../src/engine/functions/numericPairs.ts";
import { DIV_ZERO_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { rootOfProduct } from "../../src/engine/functions/analysis-math.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { exactlyTimesPowerOfTwo } from "./exactDyadic.ts";

const scaledBy = (values: number[], exponent: number): number[] => values.map((value) => timesPowerOfTwo(value, exponent));
const lastColumn = (count: number): string => String.fromCharCode("A".charCodeAt(0) + count - 1);

/** `name` over ys in row 1 and xs in row 2: a cell holds a double whole, where a literal keeps 15 of its digits. */
const pairStatistic = (name: string, ys: number[], xs: number[]): CellValue =>
  valueBelow([ys, xs], `=${name}(A1:${lastColumn(ys.length)}1,A2:${lastColumn(xs.length)}2)`);

describe("scaleExponent", () => {
  it("is 0 within 2^±240, for all zeros and for a value that is not finite", () => {
    [[1, 2, 3], [1e70, -1e-70], [2 ** 240, 2 ** -240], [0, 0], [], [Number.POSITIVE_INFINITY], [Number.NaN]].forEach((values) =>
      assert.equal(scaleExponent(values), 0, String(values)),
    );
  });

  it("is an even exponent near the largest magnitude past it", () => {
    [[1e300], [1e-300], [-1.7e308], [5e-324], [2 ** 241], [2 ** -242, 0], [1e100], [8 * 2 ** -453]].forEach((values) => {
      const exponent = scaleExponent(values);
      assert.equal(Math.abs(exponent % 2), 0, String(values));
      const largest = Math.max(...values.map(Math.abs));
      assert.ok(Math.abs(timesPowerOfTwo(largest, -exponent)) >= 0.25 && Math.abs(timesPowerOfTwo(largest, -exponent)) < 4, String(values));
    });
  });
});

describe("rootOfProduct", () => {
  it("is the root of the product while that product is a normal number", () => {
    [
      [4, 9],
      [2, 3],
      [1e-300, 1e300],
      [0.1, 0.7],
    ].forEach(([a = 0, b = 0]) => assert.equal(rootOfProduct(a, b), Math.sqrt(a * b), `${a} ${b}`));
  });

  it("is the product of the roots where the product leaves the normal numbers, and 0 for a zero sum", () => {
    assert.equal(rootOfProduct(2 ** -600, 2 ** -600), 2 ** -600);
    assert.equal(rootOfProduct(2 ** 600, 2 ** 600), 2 ** 600);
    assert.equal(rootOfProduct(0, 5), 0);
    assert.equal(rootOfProduct(5, 0), 0);
  });
});

describe("timesPowerOfTwo", () => {
  it("multiplies by powers no single double holds, exactly", () => {
    assert.equal(timesPowerOfTwo(3, 0), 3);
    assert.equal(timesPowerOfTwo(timesPowerOfTwo(1.5, -1070), 1070), 1.5);
    assert.equal(timesPowerOfTwo(5e-324, 1074), 1);
    assert.equal(timesPowerOfTwo(1, 1024), Number.POSITIVE_INFINITY);
  });
});

describe("pairScaled", () => {
  it("hands data within range to the statistic as it is", () => {
    const seen: NumericPairs[] = [];
    const pairs = { ys: [1, 2], xs: [3, 4] };
    pairScaled((given) => (seen.push(given), 7), { yDegree: 1, xDegree: 0 })(pairs);
    assert.equal(seen[0], pairs);
  });

  it("multiplies the answer back by y and x as it scales, and keeps an error", () => {
    const ratio = pairScaled(({ ys, xs }) => (ys[0] ?? 0) / (xs[0] ?? 1), { yDegree: 1, xDegree: -1 });
    assert.equal(ratio({ ys: [3e200], xs: [1.5e200] }), 2);
    assert.equal(ratio({ ys: [3e-200], xs: [1.5e200] }), 0);
    assert.equal(ratio({ ys: [3e200], xs: [1.5e-200] }), Number.POSITIVE_INFINITY);
    assert.equal(pairScaled(() => DIV_ZERO_ERROR, { yDegree: 1, xDegree: 0 })({ ys: [1e300], xs: [1] }), DIV_ZERO_ERROR);
  });
});

describe("a regression over data far from 1", () => {
  it("answers as over the data near 1, where it was #NUM!, #DIV/0! or a wrong 0", () => {
    assert.ok(Math.abs(Number(formulaValue("=RSQ({1,3,2,5}*1E307,{1,2,3,4})")) - Number(formulaValue("=RSQ({1,3,2,5},{1,2,3,4})"))) < 1e-15);
    assert.ok(Math.abs(Number(formulaValue("=CORREL({1,3,2,5}*1E307,{1,2,3,4})")) - Number(formulaValue("=CORREL({1,3,2,5},{1,2,3,4})"))) < 1e-15);
    assert.ok(Math.abs(Number(formulaValue("=PEARSON({1,3,2,5}*1E-200,{1,2,3,4}*1E-200)")) - Number(formulaValue("=PEARSON({1,3,2,5},{1,2,3,4})"))) < 1e-15);
    assert.ok(Math.abs(Number(formulaValue("=SLOPE({1,3,2,5}*1E-200,{1,2,3,4}*1E-200)")) - 1.1) < 1e-15);
    assert.equal(typeof formulaValue("=STEYX({1,3,2,5}*1E307,{1,2,3,4})"), "number");
  });

  it("fits LINEST's line and statistics", () => {
    const [[slopeOfLarge, constantOfLarge] = []] = spilledBeside("=LINEST({1E308,1E308,-5})", [[""]]);
    assert.equal(slopeOfLarge, -5e307);
    assert.ok(Math.abs(Number(constantOfLarge) - (1e308 / 3) * 5) < 1e294);
    const [line = [], errors = [], fit = []] = spilledBeside("=LINEST({1,3,2,5}*1E300,{1,2,3,4},TRUE,TRUE)", [[""]]);
    assert.ok(Math.abs(Number(line[0]) - 1.1e300) < 1e286);
    assert.equal(typeof errors[0], "number");
    assert.ok(Math.abs(Number(fit[0]) - 0.6914285714285715) < 1e-15);
    const [slopeLine = []] = spilledBeside("=LINEST({1,3,2,5},{1,2,3,4}*1E300)", [[""]]);
    assert.ok(Math.abs(Number(slopeLine[0]) - 1.1e-300) < 1e-314);
  });

  it("predicts at a new x as written, which scaling with the data would overflow", () => {
    assert.equal(formulaValue("=FORECAST.LINEAR(1E300,{5,5},{1E-300,2E-300})"), 5);
    assert.equal(formulaValue("=TREND({5,5},{1E-300,2E-300},1E300)"), 5);
    assert.equal(formulaValue("=FORECAST(3E-300,{5,6},{1E-300,2E-300})"), 7);
    assert.equal(formulaValue("=TREND({5,6},{1E-300,2E-300},3E-300)"), 7);
    assert.deepEqual(spilledBeside("=TREND({5,6},{1E-300,2E-300},{3E-300,4E-300})", [[""]]), [[7, 8]]);
    assert.ok(Math.abs(Number(formulaValue("=FORECAST.LINEAR(-1.6E308,{1,2},{1.6E308,1.7E308})")) + 31) < 1e-9);
    assert.ok(Math.abs(Number(formulaValue("=TREND({1,2},{1.6E308,1.7E308},-1.6E308)")) + 31) < 1e-9);
  });

  it("keeps a correlation whose two sums of squares multiply past the smallest normal number (#532)", () => {
    const [ys, xs] = [scaledBy([0.5, 0, 8], -453), scaledBy([-1, 0, 13], -453)];
    assert.equal(pairStatistic("RSQ", ys, xs), formulaValue("=RSQ({0.5,0,8},{-1,0,13})"));
    assert.equal(pairStatistic("CORREL", ys, xs), formulaValue("=CORREL({0.5,0,8},{-1,0,13})"));
    assert.equal(pairStatistic("CORREL", scaledBy([1, 2, 4], -230), scaledBy([3, 1, 7], -370)), formulaValue("=CORREL({1,2,4},{3,1,7})"));
  });

  it("keeps a correlation of nearly constant data, whose sums no scaling by magnitude lifts (#532)", () => {
    const nearlyConstant = [5.659799424266695e-73, 5.659799424266696e-73, 5.659799424266698e-73];
    // Two square roots and their product, each rounded once: within that many units in the last place.
    const roundings = 3;
    ["CORREL", "RSQ"].forEach((name) =>
      assert.ok(Math.abs(Number(pairStatistic(name, nearlyConstant, nearlyConstant)) - 1) <= roundings * Number.EPSILON, name),
    );
  });

  it("is still #NUM! where a sum of squares itself is past the largest number", () => {
    const [, , , , squares = []] = spilledBeside("=LINEST({1,3,2,5}*1E300,{1,2,3,4},TRUE,TRUE)", [[""]]);
    assert.deepEqual(squares, ["#NUM!", "#NUM!"]);
  });
});

const baseSeed = Number(process.env["PAIR_SCALE_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_CASES = 200;
const SMALL_VALUES = [-7, -3, -1.5, -1, 0, 0.5, 1, 2, 2.25, 3, 5, 8, 13];
// From below the scaling bound, so data left unscaled near it is drawn as well as data scaled past
// it: near the bound a correlation's two sums of squares multiplied past the normal numbers (#532:
// CORREL and RSQ of data near 2^-450 were #DIV/0!).
const LEAST_FAR_EXPONENT = 100;
const MOST_FAR_EXPONENT = 900;
const LEAST_COUNT = 3;
const MOST_EXTRA = 4;

/** A statistic as a formula over y and x, and how it scales with y and with x. */
const STATISTICS: [string, number, number][] = [
  ["CORREL", 0, 0],
  ["PEARSON", 0, 0],
  ["RSQ", 0, 0],
  ["SLOPE", 1, -1],
  ["INTERCEPT", 1, 0],
  ["STEYX", 1, 0],
  ["COVARIANCE.S", 1, 1],
  ["COVARIANCE.P", 1, 1],
];

const farExponent = (random: () => number): number =>
  (random() < 0.5 ? -1 : 1) * (LEAST_FAR_EXPONENT + Math.floor(random() * (MOST_FAR_EXPONENT - LEAST_FAR_EXPONENT)));

describe(`a statistic of data scaled by powers of two is that of the data, scaled back (seed ${baseSeed})`, () => {
  it("for generated data and exponents on both sides of the scaling bound", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const count = LEAST_COUNT + Math.floor(random() * MOST_EXTRA);
      const [ys, xs] = [Array.from({ length: count }, () => pick(random, SMALL_VALUES)), Array.from({ length: count }, () => pick(random, SMALL_VALUES))];
      const [name, yDegree, xDegree] = pick(random, STATISTICS);
      const [yExponent, xExponent] = [farExponent(random), random() < 0.5 ? 0 : farExponent(random)];
      const reference = pairStatistic(name, ys, xs);
      const scaled = pairStatistic(name, scaledBy(ys, yExponent), scaledBy(xs, xExponent));
      const expected = typeof reference === "number" ? exactlyTimesPowerOfTwo(reference, yDegree * yExponent + xDegree * xExponent) : reference;
      if (typeof expected === "number" && !Number.isFinite(expected)) return;
      assert.equal(scaled, expected, `seed ${baseSeed}: ${name} y·2^${yExponent} x·2^${xExponent} ${String(ys)} | ${String(xs)}`);
    });
  });
});

// SLOPE of y near 2^Y_EXPONENT over x near 2^X_EXPONENT: both are scaled near 1, and the slope is shifted
// back by more than 2^-1000; a nearly flat y keeps the scaled slope below 2^-TILT_BELOW, so the answer is
// subnormal and the first 2^-1000 of the shift alone would already reach the subnormal numbers.
const Y_EXPONENT = -600;
const X_EXPONENT = 400;
const X_EXPONENT_SPREAD = 6;
const TILT_BELOW = 23;
const TILT_SPREAD = 25;
const SLOPE_POINTS = 3;

/** y and x for a SLOPE whose answer is subnormal, shifted back from near 1 by more than 2^-1000. */
function subnormalSlopeData(random: Random): { ys: number[]; xs: number[] } {
  const xPower = X_EXPONENT + Math.floor(random() * X_EXPONENT_SPREAD);
  const xs = Array.from({ length: SLOPE_POINTS }, () => (1 + random()) * 2 ** xPower);
  const tilt = (1 + random()) * 2 ** -(TILT_BELOW + Math.floor(random() * TILT_SPREAD));
  return { ys: xs.map((x) => (1 + tilt * x * 2 ** -xPower) * 2 ** Y_EXPONENT), xs };
}

/** SLOPE of the data against SLOPE of the data scaled near 1, shifted back rounded once. */
function assertSlopeRoundedOnce(ys: number[], xs: number[], label: string): void {
  const [yExponent, xExponent] = [scaleExponent(ys), scaleExponent(xs)];
  const scaledSlope = pairStatistic("SLOPE", scaledBy(ys, -yExponent), scaledBy(xs, -xExponent));
  if (typeof scaledSlope !== "number") return assert.fail(`${label}: ${String(scaledSlope)}`);
  assert.equal(pairStatistic("SLOPE", ys, xs), exactlyTimesPowerOfTwo(scaledSlope, yExponent - xExponent), label);
}

describe("a slope shifted back into the subnormal numbers is rounded once", () => {
  it("answers the single rounding of the scaled slope", () => {
    const ys = [2.409919898544569e-181, 2.4099199113578895e-181, 2.409919913849738e-181];
    const xs = [5.403348580412153e121, 7.473664158651878e121, 7.8762851966250115e121];
    assertSlopeRoundedOnce(ys, xs, "pinned");
    assert.equal(pairStatistic("SLOPE", ys, xs), 6.1890664987693e-311);
  });

  it(`for generated data (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const { ys, xs } = subnormalSlopeData(random);
      assertSlopeRoundedOnce(ys, xs, `seed ${baseSeed}: ${String(ys)} | ${String(xs)}`);
    });
  });
});

describe("headroomExponent", () => {
  it("shifts the largest value only to the edge of 2^±240, keeping an even exponent", () => {
    assert.equal(headroomExponent([2 ** 1020, 1]), 780);
    assert.equal(headroomExponent([-(2 ** -1000)]), -760);
    assert.equal(headroomExponent([2 ** 241]), 0);
    assert.equal(headroomExponent([2 ** 243]), 2);
  });

  it("leaves values within the band, all-zero or non-finite ones unshifted", () => {
    [[2 ** 240, 1], [2 ** -240], [0, 0], [], [Number.NaN], [Infinity, 1]].forEach((values) =>
      assert.equal(headroomExponent(values), 0, JSON.stringify(values)),
    );
  });
});

// A power of two that keeps one bit at its lowest above the smallest double once a column is divided.
const ABOVE_SMALLEST_BITS = 54;

describe("losslessNearOneExponent", () => {
  it("is nearOneExponent's where every value divides by it exactly", () =>
    [[8, 1], [3, 0.25, -6], [2 ** 300, 1], [1e-200, 3e-201], [0.5]].forEach((values) =>
      assert.equal(losslessNearOneExponent(values), nearOneExponent(values), `${values}`),
    ));

  it("backs off to the largest even exponent that keeps the lowest bit of the smallest value", () => {
    assert.equal(losslessNearOneExponent([3, Number.MIN_VALUE]), 0);
    assert.equal(losslessNearOneExponent([12, Number.MIN_VALUE]), 0);
    assert.equal(losslessNearOneExponent([3 * 2 ** ABOVE_SMALLEST_BITS, 2 ** (ABOVE_SMALLEST_BITS - 1074)]), ABOVE_SMALLEST_BITS);
    assert.equal(losslessNearOneExponent([2 ** 100, -(2 ** -1071)]), 2);
  });

  it("never backs off below headroomExponent's, which keeps the largest value's products in range", () =>
    [
      [2 ** 600, Number.MIN_VALUE],
      [-(2 ** 1000), 3 * Number.MIN_VALUE, 1],
    ].forEach((values) => {
      assert.equal(losslessNearOneExponent(values), headroomExponent(values), `${values}`);
      assert.ok(headroomExponent(values) > 0, `${values}`);
    }));

  it("divides every value exactly by what it answers where the largest value's products stay in range", () =>
    [
      [3, Number.MIN_VALUE],
      [2 ** 200, 5e-324, 7e-310],
      [12, 3 * Number.MIN_VALUE],
    ].forEach((values) => {
      const exponent = losslessNearOneExponent(values);
      assert.equal(headroomExponent(values), 0, `${values}`);
      values.forEach((value) => assert.equal(timesPowerOfTwo(timesPowerOfTwo(value, -exponent), exponent), value, `${value} by ${exponent}`));
    }));

  it("answers 0 for no values, zeros alone, or non-finite ones", () => {
    assert.equal(losslessNearOneExponent([]), 0);
    assert.equal(losslessNearOneExponent([0, 0]), 0);
    assert.equal(losslessNearOneExponent([Number.POSITIVE_INFINITY, 1]), 0);
  });
});
