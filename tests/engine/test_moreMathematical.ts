// The math functions added in #213 — PRODUCT, SUMSQ, QUOTIENT, MROUND, EVEN, ODD, FACT, FACTDOUBLE,
// COMBIN, PERMUT, GCD, LCM and the trigonometric ones — were #NAME?. Each domain edge is checked on
// both sides: Excel answers #NUM! / #DIV/0! there, never a plausible number.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  combinations,
  doubleFactorial,
  factorial,
  greatestCommonDivisor,
  leastCommonMultiple,
  permutations,
  quotient,
  roundToEven,
  roundToMultiple,
  roundToOdd,
} from "../../src/engine/functions/integer-math.ts";
import {
  arcCosine,
  hyperbolicCosine,
  hyperbolicSine,
  arcSine,
  arcTangentOfPoint,
  inverseHyperbolicCosine,
  inverseHyperbolicTangent,
  sqrtOfPiTimes,
  toDegrees,
  toRadians,
} from "../../src/engine/functions/trigonometry-math.ts";
import { DIV_ZERO_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { valueBelow } from "./formulaAnswers.ts";

describe("factorial / doubleFactorial", () => {
  it("truncates and multiplies", () => {
    assert.deepEqual([0, 1, 5, 4.9].map(factorial), [1, 1, 120, 24]);
    assert.equal(factorial(1.999999999999999), 2); // 2 at 15 digits, as TRUNC reads it
    assert.equal(combinations(4.999999999999999, 2), 10);
    assert.equal(greatestCommonDivisor([11.999999999999998, 8]), 4);
    assert.deepEqual([-1, 0, 1, 6, 7].map(doubleFactorial), [1, 1, 1, 48, 105]);
  });

  it("is #NUM! below the domain and past a finite double", () => {
    assert.equal(factorial(-1), NUM_ERROR);
    assert.equal(factorial(-0.5), 1);
    assert.equal(factorial(170) === NUM_ERROR, false);
    assert.equal(factorial(171), NUM_ERROR);
    assert.equal(doubleFactorial(-2), NUM_ERROR);
    assert.equal(doubleFactorial(400), NUM_ERROR);
  });
});

describe("combinations / permutations", () => {
  it("counts choices of k out of n", () => {
    assert.equal(combinations(10, 3), 120);
    assert.equal(combinations(10, 0), 1);
    assert.equal(combinations(10, 10), 1);
    assert.equal(combinations(10.9, 3.9), 120);
    assert.equal(combinations(50, 25), 126410606437752);
    assert.equal(permutations(10, 3), 720);
    assert.equal(permutations(5, 0), 1);
  });

  it("is #NUM! for a negative argument, k past n, or n Excel does not hold in 32 bits", () => {
    [combinations, permutations].forEach((rule) => {
      assert.equal(rule(3, 5), NUM_ERROR);
      assert.equal(rule(-1, 0), NUM_ERROR);
      assert.equal(rule(5, -1), NUM_ERROR);
    });
    assert.equal(combinations(2000, 1000), NUM_ERROR);
    assert.equal(permutations(0, 0), NUM_ERROR);
    assert.equal(permutations(1e16, 0), NUM_ERROR);
    assert.equal(permutations(2147483646, 0), 1);
    assert.equal(combinations(2147483647, 0), NUM_ERROR);
    assert.equal(permutations(0.9, 0), NUM_ERROR);
    assert.equal(combinations(0, 0), 1);
  });

  it("is #NUM! at once for arguments far too large, without building the factors", () => {
    assert.equal(doubleFactorial(Number.MAX_SAFE_INTEGER), NUM_ERROR);
    assert.equal(permutations(Number.MAX_SAFE_INTEGER, 1e15), NUM_ERROR);
    assert.equal(combinations(Number.MAX_SAFE_INTEGER, 1e15), NUM_ERROR);
    assert.equal(permutations(2147483646, 1), 2147483646);
    assert.equal(combinations(1e9, 2), 499999999500000000);
  });
});

describe("greatestCommonDivisor / leastCommonMultiple", () => {
  it("works over whole numbers, truncating", () => {
    assert.equal(greatestCommonDivisor([24, 36]), 12);
    assert.equal(greatestCommonDivisor([24.9, 36]), 12);
    assert.equal(greatestCommonDivisor([7]), 7);
    assert.equal(greatestCommonDivisor([0, 0]), 0);
    assert.equal(greatestCommonDivisor([]), 0);
    assert.equal(leastCommonMultiple([4, 6]), 12);
    assert.equal(leastCommonMultiple([4, 6, 10]), 60);
    assert.equal(leastCommonMultiple([0, 6]), 0);
  });

  it("is #NUM! for a negative value", () => {
    assert.equal(greatestCommonDivisor([-1, 2]), NUM_ERROR);
    assert.equal(leastCommonMultiple([4, -6]), NUM_ERROR);
  });

  // Excel refuses a value from 2^53 up. The 15-digit rounding used to take 2^53 under the bound first.
  it("is #NUM! for a value at 2^53 or past it, and takes the one below", () => {
    [2 ** 53, 2 ** 53 + 2, 2 ** 60, 1e300].forEach((big) => {
      assert.equal(greatestCommonDivisor([big, 2]), NUM_ERROR, String(big));
      assert.equal(leastCommonMultiple([big, 0]), NUM_ERROR, String(big));
    });
    assert.equal(greatestCommonDivisor([2 ** 53 - 2, 2]), 2);
    assert.equal(leastCommonMultiple([2 ** 52, 2]), 4503599627370500); // 15 significant digits, as Excel keeps
    assert.equal(leastCommonMultiple([2 ** 52, 3]), NUM_ERROR);
    assert.equal(valueBelow([[2]], "=GCD(2^53,A1)"), "#NUM!");
    assert.equal(valueBelow([[2]], "=LCM(2^53,A1)"), "#NUM!");
  });
});

describe("quotient / roundToMultiple / roundToEven / roundToOdd", () => {
  it("QUOTIENT truncates toward zero and is #DIV/0! over 0", () => {
    assert.deepEqual([quotient(7, 2), quotient(-7, 2), quotient(7, -2)], [3, -3, -3]);
    assert.equal(quotient(1, 0), DIV_ZERO_ERROR);
    assert.equal(quotient(0.3, 0.1), 3);
  });

  it("MROUND rounds a half away from zero and wants matching signs", () => {
    assert.equal(roundToMultiple(17, 5), 15);
    assert.equal(roundToMultiple(17.5, 5), 20);
    assert.equal(roundToMultiple(-17, -5), -15);
    assert.equal(roundToMultiple(1.3, 0.2), 1.4);
    assert.equal(roundToMultiple(6.05, 0.1), 6); // Microsoft's example: the quotient is just below the half
    assert.equal(roundToMultiple(5, 0), 0);
    assert.equal(roundToMultiple(0, -5), 0);
    assert.equal(roundToMultiple(-17, 5), NUM_ERROR);
  });

  it("EVEN and ODD round away from zero", () => {
    assert.deepEqual([3.2, 2, -1, 0, -2.5].map(roundToEven), [4, 2, -2, 0, -4]);
    assert.deepEqual([2.5, 3, 0, -2, -0.5].map(roundToOdd), [3, 3, 1, -3, -1]);
  });
});

describe("trigonometry-math", () => {
  it("answers inside the domain", () => {
    assert.equal(arcSine(1), Math.PI / 2);
    assert.equal(arcCosine(-1), Math.PI);
    assert.equal(inverseHyperbolicCosine(1), 0);
    assert.equal(inverseHyperbolicTangent(0), 0);
    assert.equal(sqrtOfPiTimes(0), 0);
    assert.equal(arcTangentOfPoint(1, 0), 0);
    assert.equal(arcTangentOfPoint(0, 1), Math.PI / 2);
    assert.equal(toDegrees(Math.PI), 180);
    assert.equal(toRadians(180), Math.PI);
    assert.ok(Math.abs(toRadians(1e308) / 1.74532925199433e306 - 1) < 1e-14);
    assert.ok(Math.abs(toDegrees(1e306) / 5.72957795130823e307 - 1) < 1e-14);
  });

  it("is #NUM! just outside it, and ATAN2 of the origin #DIV/0!", () => {
    assert.equal(arcSine(1.0001), NUM_ERROR);
    assert.equal(arcCosine(-1.0001), NUM_ERROR);
    assert.equal(inverseHyperbolicCosine(0.9999), NUM_ERROR);
    assert.equal(inverseHyperbolicTangent(1), NUM_ERROR);
    assert.equal(inverseHyperbolicTangent(-1), NUM_ERROR);
    assert.equal(sqrtOfPiTimes(-0.0001), NUM_ERROR);
    assert.equal(arcTangentOfPoint(0, 0), DIV_ZERO_ERROR);
  });

  it("is #NUM! where SINH / COSH overflow", () => {
    assert.equal(hyperbolicSine(1), Math.sinh(1));
    assert.equal(hyperbolicCosine(-710), Math.cosh(-710));
    assert.equal(hyperbolicSine(1000), NUM_ERROR);
    assert.equal(hyperbolicSine(-1000), NUM_ERROR);
    assert.equal(hyperbolicCosine(1000), NUM_ERROR);
  });
});

describe("the new math functions in a sheet", () => {
  const rows = [[2, 3, "x", "", 4]];

  it("aggregate ranges as SUM does, skipping text and blanks", () => {
    assert.equal(valueBelow(rows, "=PRODUCT(A1:E1)"), 24);
    assert.equal(valueBelow(rows, "=PRODUCT(C1:D1)"), 0);
    assert.equal(valueBelow(rows, "=SUMSQ(A1:E1)"), 29);
    assert.equal(valueBelow(rows, "=GCD(A1:B1,E1)"), 1);
    assert.equal(valueBelow(rows, "=LCM(A1:B1,E1)"), 12);
  });

  it("report a bad argument rather than reading it as 0", () => {
    assert.equal(valueBelow(rows, '=PRODUCT("x")'), "#VALUE!");
    assert.equal(valueBelow(rows, '=FACT("x")'), "#VALUE!");
    assert.equal(valueBelow(rows, "=SIN(1/0)"), "#DIV/0!");
    assert.equal(valueBelow(rows, "=FACT(-1)"), "#NUM!");
    assert.equal(valueBelow(rows, "=QUOTIENT(POWER(10,308),POWER(10,-307))"), "#NUM!");
    assert.equal(valueBelow(rows, "=MROUND(POWER(10,308),POWER(10,-307))"), "#NUM!");
    assert.equal(valueBelow(rows, "=DEGREES(POWER(10,308))"), "#NUM!");
    assert.equal(valueBelow(rows, "=SINH(1000)"), "#NUM!");
    assert.equal(valueBelow(rows, "=PRODUCT(POWER(10,308),10)"), "#NUM!");
    assert.equal(valueBelow(rows, "=SUMSQ(POWER(10,200))"), "#NUM!");
  });

  it("compute from cells", () => {
    assert.equal(valueBelow(rows, "=COMBIN(E1,A1)"), 6);
    assert.equal(valueBelow(rows, "=QUOTIENT(E1*B1,A1+3)"), 2);
    assert.equal(valueBelow(rows, "=DEGREES(ATAN2(1,1))"), 45);
  });
});
