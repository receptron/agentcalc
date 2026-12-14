// NSUM, NPRODUCT and INVLAPLACE, which Excel and Google Sheets do not have. Checked against mpmath 1.3.0's
// nsum, nprod and invertlaplace(method="stehfest") (fixtures/numeric-series-reference.json, from
// tests/tools/generate_numeric_series_reference.py), the errors both ways, and generated series against
// closed forms. Generated cases print their seed; rerun one with NSERIES_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { seededRandom } from "./seededRandom.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { indexRoundsOff, rangeIndex, termCount } from "../../src/engine/functions/decimal-range-math.ts";
import { infiniteSum, isSteppable, ratesSteady } from "../../src/engine/functions/series-acceleration-math.ts";
import { infiniteProduct, logMagnitude } from "../../src/engine/functions/infinite-product-math.ts";
import { inverseLaplace, stehfestWeight, STEHFEST_TERMS } from "../../src/engine/functions/gaver-stehfest-math.ts";
import { binarySplit, overflowingSum, sumAtCommonExponent } from "../../src/engine/functions/scaled-sum-math.ts";
import { exactPartials, exactPartialSums, roundedSum } from "../../src/engine/functions/exact-sum-math.ts";

interface SeriesCase {
  formula: string;
  expected: number;
}

const isSeriesCase = (value: unknown): value is SeriesCase =>
  isObject(value) && typeof Reflect.get(value, "formula") === "string" && typeof Reflect.get(value, "expected") === "number";

// NSUM and NPRODUCT settle to about 1E-8 relative on a slowly converging series (Levin's transform in
// double precision); Gaver–Stehfest in double precision holds a few digits, so its allowance is absolute and relative.
const SERIES_TOLERANCE = 1e-8;
const LAPLACE_RELATIVE = 2e-3;
const LAPLACE_ABSOLUTE = 5e-5;

const isNear = (actual: CellValue, expected: number, relative: number, absolute = 0): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= relative * Math.abs(expected) + absolute;

const errorOf = (formula: string): string | null => {
  const value = formulaValue(formula);
  return typeof value === "string" && value.startsWith("#") ? value : null;
};

describe("NSUM, NPRODUCT and INVLAPLACE against mpmath", () => {
  const cases = referenceCases("numeric-series-reference.json", isSeriesCase);

  it("sums and multiplies each series to within 1E-8 relative", () =>
    cases
      .filter(({ formula }) => !formula.startsWith("=INVLAPLACE"))
      .forEach(({ formula, expected }) =>
        assert.ok(isNear(formulaValue(formula), expected, SERIES_TOLERANCE), `${formula}: ${String(formulaValue(formula))} vs ${expected}`),
      ));

  it("inverts each transform to within Gaver–Stehfest's few digits", () =>
    cases
      .filter(({ formula }) => formula.startsWith("=INVLAPLACE"))
      .forEach(({ formula, expected }) =>
        assert.ok(isNear(formulaValue(formula), expected, LAPLACE_RELATIVE, LAPLACE_ABSOLUTE), `${formula}: ${String(formulaValue(formula))} vs ${expected}`),
      ));
});

describe("NSUM, NPRODUCT and INVLAPLACE's ranges, words and errors", () => {
  it("sums a finite range term by term, an empty range as 0 or 1, and runs downward to -inf", () => {
    assert.equal(formulaValue("=NSUM(LAMBDA(k, k), 1, 100)"), 5050);
    assert.equal(formulaValue("=NPRODUCT(LAMBDA(k, k), 1, 10)"), 3628800);
    assert.equal(formulaValue("=NSUM(LAMBDA(k, k), 5, 4)"), 0);
    assert.equal(formulaValue("=NPRODUCT(LAMBDA(k, k), 5, 4)"), 1);
    assert.ok(isNear(formulaValue('=NSUM(LAMBDA(k, 2^k), "-inf", 0)'), 2, SERIES_TOLERANCE), String(formulaValue('=NSUM(LAMBDA(k, 2^k), "-inf", 0)')));
    assert.ok(isNear(formulaValue('=NSUM(LAMBDA(k, 1/(k^2+1)), "-INF", "Inf")'), Math.PI / Math.tanh(Math.PI), SERIES_TOLERANCE));
    assert.equal(formulaValue("=NPRODUCT(LAMBDA(k, 1 - 1/k^2), 1)"), 0);
    assert.equal(formulaValue("=NSUM(LAMBDA(k, IF(k < 5, k, 0)), 1)"), 10);
  });

  it("answers #NUM! for a series that does not settle, never a partial sum", () => {
    [
      "=NSUM(LAMBDA(k, 1/k), 1)",
      "=NSUM(LAMBDA(k, LN(k)/k^2), 1)",
      "=NSUM(LAMBDA(k, (-1)^k), 0)",
      "=NSUM(LAMBDA(k, 2^k), 0)",
      "=NSUM(LAMBDA(k, (-1)^k*k), 0)",
      '=NSUM(LAMBDA(k, 1), "inf")',
      '=NSUM(LAMBDA(k, 1), 1, "-inf")',
      "=NPRODUCT(LAMBDA(k, 2), 1)",
      "=NSUM(LAMBDA(k, 1), 1, 2000000)",
      "=NSUM(LAMBDA(k, 1/k^0.9), 1)",
      "=NSUM(LAMBDA(k, IF(k < 20, 1/k^2, 0.5)), 1)",
      "=NSUM(LAMBDA(k, IF(MOD(k, 5) = 0, 1/k, 0)), 1)",
      "=NPRODUCT(LAMBDA(k, -1), 1)",
      "=NSUM(LAMBDA(k, IF(k < 20, 1/k^2, 0.001/k)), 1)",
      "=NSUM(LAMBDA(k, IF(k < 20, 1/k^2, 0.1/k^2)), 1)",
      "=NSUM(LAMBDA(k, 1), 1E16, 1E16)",
      "=NPRODUCT(LAMBDA(k, 2), 1, 1E16)",
    ].forEach((formula) => assert.equal(errorOf(formula), "#NUM!", formula));
  });

  it("propagates a term's error, refuses a non-function and a method it does not know", () => {
    assert.equal(errorOf("=NSUM(LAMBDA(k, 1/(k-3)), 1)"), "#DIV/0!");
    assert.equal(errorOf("=NSUM(LAMBDA(k, NA()), 1, 3)"), "#N/A");
    assert.equal(errorOf("=NSUM(5, 1)"), "#VALUE!");
    assert.equal(errorOf('=INVLAPLACE(LAMBDA(s, 1/s), 1, "talbot")'), "#VALUE!");
    assert.equal(formulaValue('=INVLAPLACE(LAMBDA(s, 1/s), 1, "STEHFEST")'), formulaValue("=INVLAPLACE(LAMBDA(s, 1/s), 1)"));
    assert.equal(errorOf("=INVLAPLACE(LAMBDA(s, 1/s), 0)"), "#NUM!");
    assert.equal(errorOf("=INVLAPLACE(LAMBDA(s, 1/s), -1)"), "#NUM!");
    assert.equal(errorOf("=INVLAPLACE(LAMBDA(s, 1/(s-1)), 1)"), null);
  });

  it("is refused with too few or too many arguments", () => {
    [
      "=NSUM(LAMBDA(k, k))",
      "=NSUM(LAMBDA(k, k), 1, 2, 3)",
      "=NPRODUCT(LAMBDA(k, k))",
      "=INVLAPLACE(LAMBDA(s, s))",
      '=INVLAPLACE(LAMBDA(s, s), 1, "stehfest", 1)',
    ].forEach((formula) => assert.equal(errorOf(formula), "#ERROR!", formula));
  });
});

describe("NSUM, NPRODUCT and INVLAPLACE at their edges", () => {
  it("counts a fractional range by its own steps, so a rounded end − start keeps the last term", () => {
    assert.equal(formulaValue("=NSUM(LAMBDA(k, 1), 1.1, 4.1)"), 4);
    assert.equal(formulaValue("=NPRODUCT(LAMBDA(k, 2), 1.1, 4.1)"), 16);
    assert.equal(termCount(1.1, 4.1), 4);
    assert.equal(termCount(1, 100), 100);
    assert.equal(termCount(5, 4), 0);
    assert.equal(termCount(5, 3), 0);
    assert.equal(termCount(0.5, 0.5), 1);
    assert.equal(termCount(0.14, 1.14), 2);
    assert.equal(termCount(-539.8, -511.8), 29);
    assert.equal(termCount(0, 1 - 2 ** -51), 1);
    assert.equal(termCount(2 ** -51, 1), 1);
    assert.equal(termCount(-9.7, 0.3), 11);
    assert.equal(termCount(1 + 2 ** -52, 1), 0);
    assert.equal(termCount(2 ** 51 - 0.5, 2 ** 51 + 2), 3);
    assert.equal(termCount(5e-324, 1), 1);
    assert.deepEqual([rangeIndex(0.14)(1), rangeIndex(-9.7)(10), rangeIndex(5)(3), rangeIndex(2 ** -51)(1)], [1.14, 0.3, 8, 1 + 2 ** -51]);
    const offBy20Bits = (start: number, steps: number): boolean => indexRoundsOff(start, steps, 20);
    assert.deepEqual([offBy20Bits(0.14, 1), offBy20Bits(-9.7, 10), offBy20Bits(8589934591.2, 1)], [false, false, false]);
    assert.deepEqual([offBy20Bits(2 ** 35 + 0.2, 0), offBy20Bits(2 ** 34 + 0.2, 2 ** 34), offBy20Bits(2 ** 49 + 0.25, 0)], [true, true, true]);
  });

  it("sums a range whose partial sums pass the number range, and a series whose terms underflow", () => {
    assert.equal(formulaValue("=NSUM(LAMBDA(k, IF(k < 3, 1E308, -1E308)), 1, 3)"), 1e308);
    assert.ok(isNear(formulaValue("=NSUM(LAMBDA(k, 0.000001^k), 0)"), 1 / (1 - 1e-6), 1e-15));
    assert.equal(isSteppable(2 ** 53 - 1), true);
    assert.equal(isSteppable(2 ** 53), true);
    assert.equal(isSteppable(2 ** 53 + 2), false);
    assert.equal(isSteppable(-Infinity), true);
    assert.equal(isSteppable(Number.NaN), false);
    assert.deepEqual(spilledBeside("=NSUM(LAMBDA(k, 0.5^ABS(k)), A1)", [[Number.NaN]]), [["#NUM!"]]);
  });

  it("makes a product with a factor of 0 zero, and keeps small, large and negative factors", () => {
    assert.equal(formulaValue("=NPRODUCT(LAMBDA(k, IF(k = 1, 0, 2)), 1)"), 0);
    assert.ok(isNear(formulaValue("=NPRODUCT(LAMBDA(k, IF(k = 1, 1E-20, 1)), 1)"), 1e-20, 1e-14));
    assert.ok(isNear(formulaValue("=NPRODUCT(LAMBDA(k, IF(k = 1, 1E-16, 1)), 1)"), 1e-16, 1e-14));
    assert.ok(isNear(formulaValue("=NPRODUCT(LAMBDA(k, IF(k < 3, 1E-200, 1E200)), 1, 4)"), 1, 1e-14));
    assert.equal(formulaValue('=NPRODUCT(LAMBDA(k, IF(k = 0, 0, 2)), "-inf", "inf")'), 0);
    assert.ok(isNear(formulaValue('=NPRODUCT(LAMBDA(k, IF(ABS(k) < 3, IF(k < 0, 1E150, 1E-150), 1)), "-inf", "inf")'), 1e-150, 1e-12));
    assert.ok(isNear(formulaValue("=NPRODUCT(LAMBDA(k, IF(k = 1, -2, 1 + 1/k^2)), 1)"), -Math.sinh(Math.PI) / Math.PI, SERIES_TOLERANCE));
    assert.equal(logMagnitude(1 + 2 ** -40), Math.log1p(2 ** -40));
    assert.equal(logMagnitude(-1e-300), Math.log(1e-300));
  });

  it("inverts at a t so large or small that a weighted sample passes the number range", () => {
    assert.ok(isNear(formulaValue("=INVLAPLACE(LAMBDA(s, 1/s), 1E305)"), 1, LAPLACE_RELATIVE));
    assert.ok(isNear(formulaValue("=INVLAPLACE(LAMBDA(s, 1/s), 1E-305)"), 1, LAPLACE_RELATIVE));
    assert.ok(isNear(formulaValue("=INVLAPLACE(LAMBDA(s, 1E300/s), 1)"), 1e300, LAPLACE_RELATIVE));
    assert.deepEqual(binarySplit(-6), { mantissa: -1.5, exponent: 2 });
    assert.deepEqual(binarySplit(0), { mantissa: 0, exponent: 0 });
    assert.equal(
      sumAtCommonExponent([
        { mantissa: 1, exponent: 1100 },
        { mantissa: -1, exponent: 1100 },
        { mantissa: 1.5, exponent: 1000 },
      ]),
      1.5 * 2 ** 1000,
    );
    assert.equal(sumAtCommonExponent([]), 0);
  });
});

describe("NSUM and NPRODUCT where terms cancel, halves meet and indices end", () => {
  it("keeps a residual that cancelling terms near the largest number leave, and adds two-sided halves at one exponent", () => {
    assert.equal(formulaValue("=NSUM(LAMBDA(k, IF(k = 1, 1E308, IF(k = 2, -1E308, 1E-20))), 1, 3)"), 1e-20);
    assert.equal(formulaValue('=NSUM(LAMBDA(k, IF(ABS(k + 0.5) < 2, SIGN(k + 0.5)*1E308, 0)), "-inf")'), 0);
  });

  it("passes on a factor's error before a zero factor's 0, and refuses an infinite range whose indices pass 2^53", () => {
    assert.equal(errorOf('=NPRODUCT(LAMBDA(k, IF(k < 0, NA(), IF(k = 0, 0, 2))), "-inf")'), "#N/A");
    assert.equal(errorOf("=NSUM(LAMBDA(k, IF(k - 2^53 = 0, 1, 0)), 2^53 - 1)"), "#NUM!");
    assert.equal(errorOf('=NSUM(LAMBDA(k, 0), "-inf", -2^53 + 1)'), "#NUM!");
    assert.deepEqual(spilledBeside("=NSUM(LAMBDA(k, 0), A1)", [[2 ** 53 - 63]]), [[0]]);
    assert.deepEqual(spilledBeside("=NSUM(LAMBDA(k, 0), A1)", [[2 ** 53 - 62]]), [["#NUM!"]]);
    assert.deepEqual(spilledBeside('=NSUM(LAMBDA(k, 0), "-inf", A1)', [[-(2 ** 53) + 63]]), [[0]]);
    assert.deepEqual(spilledBeside('=NSUM(LAMBDA(k, 0), "-inf", A1)', [[-(2 ** 53) + 62]]), [["#NUM!"]]);
  });

  it("refuses a series that hides a divergent part under a large one, and passes on a term's error from either half", () => {
    assert.equal(errorOf("=NSUM(LAMBDA(k, 1E9*0.5^(k - 1) + 1/k), 1)"), "#NUM!");
    assert.equal(errorOf('=NSUM(LAMBDA(k, 1/(k + 1)), "-inf")'), "#DIV/0!");
  });

  it("keeps a residual below the scaling's reach, and sums terms near the smallest normal number", () => {
    assert.equal(formulaValue("=NSUM(LAMBDA(k, IF(k < 3, 1E308, IF(k < 5, -1E308, 1E-20))), 1, 5)"), 1e-20);
    const tiny = formulaValue("=NSUM(LAMBDA(k, EXP(-710 - k/10)), 0)");
    assert.ok(typeof tiny === "number" && Math.abs(tiny / 4.70383015392185e-308 - 1) < 1e-10, String(tiny));
    assert.equal(overflowingSum([1e308, 1e308, -1e308, -1e308, 1e-20]), 1e-20);
    assert.equal(overflowingSum([1e308, 1e308, -1e308]), 1e308);
    assert.equal(overflowingSum([1e308, 1e308]), Infinity);
    assert.equal(overflowingSum([1, 2]), 3);
    assert.equal(overflowingSum([]), 0);
  });

  it("keeps a normal residual between cancelling terms, scales a limit past the largest number, and passes on a factor's error beside a 0", () => {
    assert.equal(formulaValue("=NSUM(LAMBDA(k, IF(k < 3, 1E308, IF(k = 3, 1, -1E308))), 1, 5)"), 1);
    assert.equal(overflowingSum([1e308, 1e308, 3, -1e308, -1e308]), 3);
    const twoSided = formulaValue('=NSUM(LAMBDA(k, IF(k >= 0, 2E306*0.99^k, -1E306*0.99^(-1 - k))), "-inf")');
    assert.ok(typeof twoSided === "number" && Math.abs(twoSided / 1e308 - 1) < 1e-10, String(twoSided));
    assert.equal(errorOf("=NPRODUCT(LAMBDA(k, IF(k = 1, 0, IF(k = 2, SQRT(-1), 1))), 1)"), "#NUM!");
    assert.equal(formulaValue("=NPRODUCT(LAMBDA(k, IF(k = 1, 0, 1/k)), 1)"), 0);
  });
});

describe("NSUM and NPRODUCT summed exactly, refused where they cannot be trusted", () => {
  it("adds every partial sum exactly, and refuses terms that barely shrink or that no confirmed transform settles", () => {
    assert.equal(formulaValue("=NSUM(LAMBDA(k, IF(k = 2, 1, IF(k = 1, 1E20, -1E20))), 1, 3)"), 1);
    assert.equal(formulaValue("=NSUM(LAMBDA(k, IF(k < 3, 1E308, IF(k = 3, 1, IF(k < 6, -1E308, 0)))), 1)"), 1);
    assert.equal(errorOf("=NSUM(LAMBDA(k, (1 - 2^(-47))^k), 0)"), "#NUM!");
    assert.equal(errorOf("=NSUM(LAMBDA(k, 1/(k*k + 16)), 1)"), "#NUM!");
    assert.equal(errorOf("=NSUM(LAMBDA(k, 0.9^k + 1E-6*0.999999^k), 0)"), "#NUM!");
    assert.equal(errorOf("=INVLAPLACE(LAMBDA(s, 1/s), 2E-307)"), "#NUM!");
  });

  it("keeps a residual through nested cancellation, leaves an interior 0 to Wynn, and refuses fractional indices from 2^52", () => {
    assert.equal(formulaValue("=NSUM(LAMBDA(k, CHOOSE(k, 1E40, 1E20, 1, -1E20, -1E40)), 1, 5)"), 1);
    assert.deepEqual(exactPartialSums([1e40, 1e20, 1, -1e20, -1e40]), [1e40, 1e40, 1e40, 1e40, 1]);
    assert.deepEqual(exactPartialSums([]), []);
    assert.equal(errorOf("=NSUM(LAMBDA(k, (k - 38)*0.95^k), 0)"), "#NUM!");
    assert.deepEqual(spilledBeside("=NSUM(LAMBDA(k, 1), A1, A2)", [[2 ** 52 - 0.5], [2 ** 52 + 2]]), [["#NUM!"]]);
    assert.deepEqual(spilledBeside("=NSUM(LAMBDA(k, 1), A1, A2)", [[2 ** 51 - 0.5], [2 ** 51 + 2]]), [[3]]);
    assert.equal(formulaValue("=NSUM(LAMBDA(k, k), 0.5, 3.5)"), 8);
  });

  it("rounds the exact sum once, keeps a residual across overflowing groups, and refuses rounded indices and lost samples", () => {
    assert.equal(roundedSum([2 ** -110, 2 ** -53, 1]), 1 + 2 ** -52);
    assert.deepEqual(exactPartialSums([1, 2 ** -53, 2 ** -110]), [1, 1, 1 + 2 ** -52]);
    assert.equal(roundedSum([2 ** -53, 1]), 1);
    assert.equal(roundedSum([]), 0);
    assert.equal(formulaValue("=NSUM(LAMBDA(k, CHOOSE(k, 1E308, 1E308, -1E308, -1E308, 1, -0.5, -0.5, 1E-20)), 1, 8)"), 1e-20);
    assert.deepEqual(spilledBeside("=NSUM(LAMBDA(k, 1), A1, A2)", [[2 ** 51 - 0.75], [2 ** 51 + 1]]), [["#NUM!"]]);
    assert.equal(formulaValue("=NSUM(LAMBDA(k, k), 0.1, 4.1)"), 10.5);
    assert.equal(errorOf("=INVLAPLACE(LAMBDA(s, 0.1/s), 1E-306)"), "#NUM!");
    assert.equal(errorOf("=INVLAPLACE(LAMBDA(s, EXP(-s)), 0.001)"), "#NUM!");
    assert.equal(formulaValue("=INVLAPLACE(LAMBDA(s, 0), 1)"), 0);
    assert.equal(formulaValue("=INVLAPLACE(LAMBDA(s, 0), 1E-309)"), 0);
  });

  it("rounds a sum at the edge of the range, stops growing past it, and leaves an empty range empty", () => {
    assert.equal(overflowingSum([-1, 2 ** 970, Number.MAX_VALUE]), Number.MAX_VALUE);
    assert.equal(overflowingSum([1, 2 ** 970, Number.MAX_VALUE]), Infinity);
    assert.equal(exactPartials(Array.from({ length: 5000 }, () => 1e308)).length, 1);
    assert.deepEqual(spilledBeside("=NSUM(LAMBDA(k, 2), A1, A2)", [[-4503599627370495.5], [-4503599627370496]]), [[0]]);
    assert.deepEqual(spilledBeside("=NPRODUCT(LAMBDA(k, 2), A1, A2)", [[-4503599627370495.5], [-4503599627370496]]), [[1]]);
    assert.equal(errorOf("=NSUM(LAMBDA(k, 1/k^2), 376)"), "#NUM!");
  });

  it("judges the terms to shrink before scaling them, so a growing tail flushed by the scaling is still #NUM!", () => {
    assert.equal(errorOf("=NSUM(LAMBDA(k, IF(k=1, 1E308, 1E-40*2^k)), 1)"), "#NUM!");
    assert.equal(formulaValue("=NSUM(LAMBDA(k, IF(k=1, 1E308, 0)), 1)"), 1e308);
  });

  it("refuses terms that grow again within the last quarter, and takes a sum the last terms no longer move", () => {
    assert.equal(errorOf("=NSUM(LAMBDA(k, (k-47.5)^5*0.96^k), 0)"), "#NUM!");
    assert.equal(errorOf("=NSUM(LAMBDA(k, (k-59.5)^9*0.95^k), 0)"), "#NUM!");
    assert.ok(isNear(formulaValue("=NSUM(LAMBDA(k, (k-59.5)*0.5^k), 0)"), -117, SERIES_TOLERANCE));
    assert.equal(errorOf("=NSUM(LAMBDA(k, 1/k^2 - 0.3*0.84^k), 1)"), "#NUM!");
    assert.equal(formulaValue("=NSUM(LAMBDA(k, k*0.5^k), 0)"), 2);
    assert.equal(errorOf("=NSUM(LAMBDA(k, IF(MOD(k, 5) = 0, 1/k, 0)), 1)"), "#NUM!");
  });

  it("takes Wynn's settled estimate before Levin's, and reads a range from −∞ from its first index", () => {
    const sum = formulaValue("=NSUM(LAMBDA(k, 0.99961^k), 0)");
    assert.ok(isNear(sum, 1 / (1 - 0.99961), SERIES_TOLERANCE), String(sum));
    assert.equal(errorOf('=NSUM(LAMBDA(k, 1/k^2), "-inf", -376)'), "#NUM!");
    assert.ok(isNear(formulaValue('=NSUM(LAMBDA(k, 0.5^ABS(k)), "-inf", 0)'), 2, SERIES_TOLERANCE));
  });
});

describe("NSUM where a power law sits beside a larger geometric part", () => {
  it("refuses a sum whose transforms miss the power law's tail, or that diverges", () => {
    assert.equal(errorOf("=NSUM(LAMBDA(k, 1/k + 245000*0.78^k), 1)"), "#NUM!");
    assert.equal(errorOf("=NSUM(LAMBDA(k, 1/k^2 + 4100*0.78^k), 1)"), "#NUM!");
    assert.equal(errorOf("=NSUM(LAMBDA(k, 1/k + 8E9*0.3^k), 1)"), "#NUM!");
    assert.equal(errorOf("=NSUM(LAMBDA(k, 1/k^2 + 3000*k*0.746^k), 1)"), "#NUM!");
    assert.equal(errorOf("=NSUM(LAMBDA(k, 1/k + 1E12*0.579^k), 1)"), "#NUM!");
    assert.equal(errorOf("=NSUM(LAMBDA(k, k^18*(-0.573)^k), 1)"), "#NUM!");
    assert.equal(errorOf("=NSUM(LAMBDA(k, SIN(k)), 0)"), "#NUM!");
  });

  it("sums a geometric series whose transform lands a rounding short of its exact remainder", () => {
    const ratio = 0.752258576033637;
    assert.ok(isNear(formulaValue(`=NSUM(LAMBDA(k, ${String(ratio)}^k), 0)`), 1 / (1 - ratio), 1e-12));
  });

  it("sums a cosine times a geometric term, two nearly equal ratios, to its closed form", () => {
    const [angle, ratio] = [0.003, 0.91];
    const closedForm = (1 - ratio * Math.cos(angle)) / (1 - 2 * ratio * Math.cos(angle) + ratio * ratio);
    const sum = formulaValue(`=NSUM(LAMBDA(k, COS(${String(angle)}*k)*${String(ratio)}^k), 0)`);
    assert.ok(isNear(sum, closedForm, 1e-8), String(sum));
  });

  it("refuses a rate that jumps back periodically, and a divergent series below its first term", () => {
    assert.equal(errorOf("=NSUM(LAMBDA(k, 0.98^(k-MOD(k,22)/2)), 0)"), "#NUM!");
    assert.equal(errorOf("=NSUM(LAMBDA(k, 0.96^(k-MOD(k,22)/2)), 0)"), "#NUM!");
    assert.equal(errorOf("=NSUM(LAMBDA(k, 0.98^(k-MOD(k,32)/2)), 0)"), "#NUM!");
    assert.equal(errorOf("=NSUM(LAMBDA(k, (-1)^k*0.98^(k-MOD(k,16)/2)), 0)"), "#NUM!");
    assert.equal(errorOf("=NSUM(LAMBDA(k, 0.99^k*SIGN(MOD(k,22))), 0)"), "#NUM!");
    assert.equal(errorOf("=NSUM(LAMBDA(k, IF(k=99,-1.7,300/k/(k+1))*1E308), 99)"), "#NUM!");
    assert.equal(errorOf("=NSUM(LAMBDA(k, 0.954^k-(77/46*0.999999)*0.923^k), 0)"), "#NUM!");
    assert.equal(errorOf("=NSUM(LAMBDA(k, k*COS(0.0013*k)*0.946^k), 1)"), "#NUM!");
    assert.equal(errorOf("=NSUM(LAMBDA(k, (263026799/k)^20), 263026799)"), "#NUM!");
    assert.equal(errorOf("=NSUM(LAMBDA(k, 0.999999374546^k), 0)"), "#NUM!");
    const tinyRatio = 0.00000664768740532562;
    assert.equal(
      infiniteSum((k) => tinyRatio ** k, 0),
      1 / (1 - tinyRatio),
    );
    assert.equal(errorOf("=NSUM(LAMBDA(k, 1/k^0.9), 1.3E-15)"), "#NUM!");
    const powers = (base: number): number[] => Array.from({ length: 8 }, (_, k) => base ** k / (k + 1));
    assert.deepEqual(
      [ratesSteady(powers(0.9)), ratesSteady(powers(-0.9)), ratesSteady([1, 0.5, 0.4, 0.1]), ratesSteady([1, -0.5, 0.4, -0.1])],
      [true, true, false, false],
    );
  });
});

describe("NSUM and NPRODUCT where the terms end or the last index rounds", () => {
  it("takes a series whose last terms are 0 as ended, counts an end reached up to rounding, and steps to 2^53", () => {
    assert.equal(formulaValue("=NSUM(LAMBDA(k, IF(k<=40, 1, 0)), 1)"), 40);
    assert.equal(formulaValue("=NPRODUCT(LAMBDA(k, IF(k<=40, 2, 1)), 1)"), 2 ** 40);
    assert.ok(isNear(formulaValue("=NSUM(LAMBDA(k, 1E-295*0.5^k), 0)"), 2e-295, SERIES_TOLERANCE));
    assert.equal(formulaValue("=NSUM(LAMBDA(k, 1), 0.14, 1.14)"), 2);
    assert.equal(formulaValue("=NPRODUCT(LAMBDA(k, 2), 0.14, 1.14)"), 4);
    assert.equal(formulaValue("=NSUM(LAMBDA(k, 1), 2^53-1, 2^53)"), 2);
    assert.equal(formulaValue("=NSUM(LAMBDA(k, 1), -9.7, 0.3)"), 11);
    assert.equal(formulaValue("=NPRODUCT(LAMBDA(k, 2), -9.7, 0.3)"), 2048);
    assert.equal(formulaValue("=NSUM(LAMBDA(k, 1/0), 1+2^-52, 1)"), 0);
    assert.equal(formulaValue("=NSUM(LAMBDA(k, 1/(1-k)), 0, 1-2^-51)"), 1);
    assert.ok(isNear(formulaValue("=NSUM(LAMBDA(k, SQRT(1.14-k)), 0.14, 1.14)"), 1, SERIES_TOLERANCE));
    assert.equal(Math.abs(Number(formulaValue("=NPRODUCT(LAMBDA(k, k-1.14), 0.14, 1.14)"))), 0);
    assert.equal(formulaValue("=NSUM(LAMBDA(k, 1), 8589934591.2, 8589934592.2)"), 2);
    assert.equal(formulaValue("=NPRODUCT(LAMBDA(k, 2), 8589934591.2, 8589934592.2)"), 4);
    assert.equal(formulaValue("=NSUM(LAMBDA(k, 0), 8589934591.2)"), 0);
  });
});

describe("Gaver–Stehfest's weights", () => {
  it("sum to zero (to rounding in their size), and Σ Vₖ/k = 1 so that 1/s inverts to 1", () => {
    const weights = Array.from({ length: STEHFEST_TERMS }, (_, i) => stehfestWeight(i + 1, STEHFEST_TERMS));
    const size = weights.reduce((sum, w) => sum + Math.abs(w), 0);
    assert.ok(Math.abs(weights.reduce((sum, w) => sum + w, 0)) <= Number.EPSILON * size);
    assert.ok(Math.abs(weights.reduce((sum, w, i) => sum + w / (i + 1), 0) - 1) < 1e-6);
  });
});

const SEED = Number(process.env["NSERIES_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 40;

// Late starts drawn for the tail property: from 2 up to this many.
const LATE_STARTS = 5000;

// Decimal ranges drawn for the term-count property: places after the point, and the reach of each end in steps.
const MOST_PLACES = 4;
const RANGE_REACH = 1000;
const RANGE_TRIALS = 2000;

describe(`NSUM, NPRODUCT and INVLAPLACE over generated parameters (seed ${SEED})`, () => {
  const random = seededRandom(SEED);

  it("sums a geometric series and Σ (−x)ᵏ/(k + 1) to their closed forms", () =>
    Array.from({ length: TRIALS }).forEach(() => {
      const r = 1.8 * random() - 0.9;
      const geometric = infiniteSum((k) => r ** k, 0);
      assert.ok(isNear(geometric, 1 / (1 - r), SERIES_TOLERANCE), `seed ${SEED}, r=${r}: ${String(geometric)}`);
      const x = 0.1 + 0.9 * random();
      const alternating = infiniteSum((k) => ((-1) ** k * x ** k) / (k + 1), 0);
      assert.ok(isNear(alternating, Math.log1p(x) / x, SERIES_TOLERANCE), `seed ${SEED}, x=${x}: ${String(alternating)}`);
    }));

  it("multiplies Π(1 − x²/k²) to sin(πx)/(πx)", () =>
    Array.from({ length: TRIALS }).forEach(() => {
      const x = 0.75 * random() + 0.2;
      const product = infiniteProduct((k) => 1 - (x * x) / (k * k), 1);
      assert.ok(isNear(product, Math.sin(Math.PI * x) / (Math.PI * x), SERIES_TOLERANCE), `seed ${SEED}, x=${x}: ${String(product)}`);
    }));

  it("sums the tail Σ 1/(k(k + 1)) from a late start to 1/start, or refuses it", () =>
    Array.from({ length: TRIALS }).forEach(() => {
      const start = 2 + Math.floor(LATE_STARTS * random());
      const tail = infiniteSum((k) => 1 / (k * (k + 1)), start);
      assert.ok(tail === NUM_ERROR || isNear(tail, 1 / start, SERIES_TOLERANCE), `seed ${SEED}, start=${start}: ${String(tail)}`);
    }));

  it("counts the terms of a decimal range as its decimals mean, though the doubles round", () =>
    Array.from({ length: RANGE_TRIALS }).forEach(() => {
      const places = Math.floor(MOST_PLACES * random());
      const scale = 10 ** places;
      const [first, last] = [0, 0].map(() => Math.round((2 * random() - 1) * RANGE_REACH * scale));
      const [start, end] = [first ?? 0, last ?? 0].map((scaled) => Number((scaled / scale).toFixed(places)));
      const exact = (last ?? 0) < (first ?? 0) ? 0 : Math.floor(((last ?? 0) - (first ?? 0)) / scale) + 1;
      assert.equal(termCount(start ?? 0, end ?? 0), exact, `seed ${SEED}, ${String(start)} to ${String(end)}`);
    }));

  it("inverts a/(s(s+a)) to 1 − e^(−at)", () =>
    Array.from({ length: TRIALS }).forEach(() => {
      const [a, t] = [0.2 + 2 * random(), 0.2 + 4 * random()];
      const inverse = inverseLaplace((s) => a / (s * (s + a)), t);
      assert.ok(isNear(inverse, 1 - Math.exp(-a * t), LAPLACE_RELATIVE, LAPLACE_ABSOLUTE), `seed ${SEED}, a=${a}, t=${t}: ${String(inverse)}`);
    }));
});

// The geometric part's weight and ratio drawn for the power-law-beside-geometric property.
const LARGEST_WEIGHT_DECADE = 4;
const RATIO_SPREAD = 0.3;
const LEAST_RATIO = 0.6;
// A power law beside a much larger geometric part is held to the power-law accuracy, not the 1E-8 of SERIES_TOLERANCE.
const BESIDE_GEOMETRIC_TOLERANCE = 1e-7;

describe(`NSUM of a power law beside a large geometric part (seed ${SEED})`, () => {
  const random = seededRandom(SEED + 1);

  it("sums 1/k² + c·r^k to ζ(2) + cr/(1 − r) or refuses it, and refuses 1/k + c·r^k", () =>
    Array.from({ length: TRIALS }).forEach(() => {
      const [c, r] = [10 ** (2 + LARGEST_WEIGHT_DECADE * random()), LEAST_RATIO + RATIO_SPREAD * random()];
      const convergent = infiniteSum((k) => 1 / k ** 2 + c * r ** k, 1);
      const closed = Math.PI ** 2 / 6 + (c * r) / (1 - r);
      assert.ok(convergent === NUM_ERROR || isNear(convergent, closed, BESIDE_GEOMETRIC_TOLERANCE), `seed ${SEED}, c=${c}, r=${r}: ${String(convergent)}`);
      assert.equal(
        infiniteSum((k) => 1 / k + c * r ** k, 1),
        NUM_ERROR,
        `seed ${SEED}, c=${c}, r=${r}`,
      );
    }));
});
