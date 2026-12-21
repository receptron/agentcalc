// When getrf (numpy.linalg's elimination) reaches an exact 0 pivot, and that MINVERSE, MDETERM, MSOLVE, MPOWER
// and MCOND refuse exactly those matrices on top of the ones their own elimination refuses, per the fixture
// tests/tools/generate_singular_pivot_reference.py writes from scipy.linalg.lu_factor and numpy.linalg.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getrfMultiplier, getrfPivotIndex, getrfReachesZeroPivot } from "../../src/engine/functions/getrfVerdict.ts";
import { determinant, inverse, NUMPY_VERDICT, type Matrix } from "../../src/engine/functions/matrix-math.ts";
import { solveSystem } from "../../src/engine/functions/linear-algebra-math.ts";
import { conditionNumber } from "../../src/engine/functions/matrix-subspace-math.ts";
import { matrixPower } from "../../src/engine/functions/matrix-function-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { expectAll } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";

const SMALLEST_SUBNORMAL = 2 ** -1074;
// An inverse entry may differ from scipy's by this many rounding units of the inverse's largest entry, times
// the condition number: both are backward stable, but their pivots and sums round apart.
const INVERSE_TOLERANCE = 64 * Number.EPSILON;
const LARGEST_HILBERT = 12;

const ISSUE_EXAMPLE = [
  [11, 11],
  [15, 15],
];
// Its second pivot column passes the largest number: 1E308 − (−1)·1E308.
const OVERFLOWING = [
  [1, 1e308],
  [-1, 1e308],
];
const OVERFLOWS_UNTIL_CENTRED = [
  [4e307, 8.163265306122449e307],
  [4.9e307, 1e308],
];
// A pivot below sfmin, whose multiplier getf2 divides for; shifted up, 19·(1/21) would round otherwise.
const BELOW_SFMIN = 2 ** -1027;
const DEPENDENT_BELOW_SFMIN = [
  [19 * BELOW_SFMIN, 19 * BELOW_SFMIN],
  [21 * BELOW_SFMIN, 21 * BELOW_SFMIN],
];

const isNumError = (value: unknown): boolean => isSpreadsheetErrorValue(value) && value.code === "#NUM!";
const hilbert = (n: number): Matrix => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_c, j) => 1 / (i + j + 1)));

describe("getrfPivotIndex: getrf's pivot (idamax) in a column", () => {
  it("takes the largest magnitude, the first of those that tie, whatever its sign", () => {
    assert.equal(getrfPivotIndex([11, 15]), 1);
    assert.equal(getrfPivotIndex([-15, 15, 3]), 0);
    assert.equal(getrfPivotIndex([2, -7, 7, -7]), 1);
    assert.equal(getrfPivotIndex([0, 0, 1]), 2);
    assert.equal(getrfPivotIndex([5]), 0);
  });

  it("tells subnormal entries apart by size", () => {
    assert.equal(getrfPivotIndex([SMALLEST_SUBNORMAL, 3 * SMALLEST_SUBNORMAL, 2 * SMALLEST_SUBNORMAL]), 1);
    assert.equal(getrfPivotIndex([SMALLEST_SUBNORMAL, 0]), 0);
  });

  it("answers -1 for a column of zeros (either sign) or none, and never takes a NaN", () => {
    assert.equal(getrfPivotIndex([]), -1);
    assert.equal(getrfPivotIndex([0, -0, 0]), -1);
    assert.equal(getrfPivotIndex([Number.NaN, Number.NaN]), -1);
    assert.equal(getrfPivotIndex([Number.NaN, 2, 0]), 1);
  });
});

describe("getrfMultiplier: getf2's multiplier of the pivot row", () => {
  it("multiplies by 1/pivot, so an identical column is left at an exact 0", () => {
    assert.equal(getrfMultiplier(11, 15), 11 * (1 / 15));
    assert.equal(11 - getrfMultiplier(11, 15) * 15, 0);
    // Pivoting on the smaller row, as the scaled rule does on the issue example, leaves a residual.
    assert.notEqual(1.875 - (1.875 / 1.375) * 1.375, 0);
    assert.equal(getrfMultiplier(0, 3), 0);
  });

  it("divides by a pivot below the smallest normal number, whose reciprocal overflows", () => {
    assert.equal(getrfMultiplier(SMALLEST_SUBNORMAL, 2 * SMALLEST_SUBNORMAL), 0.5);
    assert.equal(getrfMultiplier(2 ** -1060, 2 ** -1060), 1);
    assert.equal(getrfMultiplier(19 * BELOW_SFMIN, 21 * BELOW_SFMIN), (19 * BELOW_SFMIN) / (21 * BELOW_SFMIN));
    assert.notEqual(getrfMultiplier(19 * BELOW_SFMIN, 21 * BELOW_SFMIN), 19 * (1 / 21));
  });
});

describe("getrfReachesZeroPivot: singular", () => {
  it("finds exactly dependent columns and rows, and matrices of zeros, singular", () => {
    assert.equal(getrfReachesZeroPivot(ISSUE_EXAMPLE), true);
    assert.equal(getrfReachesZeroPivot([[0]]), true);
    assert.equal(getrfReachesZeroPivot([[-0]]), true);
    assert.equal(getrfReachesZeroPivot(Array.from({ length: 3 }, () => [0, 0, 0])), true);
    assert.equal(
      getrfReachesZeroPivot([
        [1, 2, 3],
        [2, 4, 7],
        [3, 6, 10],
      ]),
      true,
    );
  });

  it("follows getf2 below sfmin, dividing by the pivot", () => {
    assert.equal(getrfReachesZeroPivot(DEPENDENT_BELOW_SFMIN), true);
  });
});

describe("getrfReachesZeroPivot: not singular, or no verdict", () => {
  it("finds invertible matrices, ill-conditioned or needing rows exchanged, not singular", () => {
    Array.from({ length: LARGEST_HILBERT }, (_, n) => hilbert(n + 1)).forEach((h) => assert.equal(getrfReachesZeroPivot(h), false, `Hilbert ${h.length}`));
    assert.equal(getrfReachesZeroPivot([[-3]]), false);
    assert.equal(
      getrfReachesZeroPivot([
        [0, 1],
        [1, 0],
      ]),
      false,
    );
    assert.equal(
      getrfReachesZeroPivot([
        [0, 0, 1],
        [1, 0, 0],
        [0, 1, 0],
      ]),
      false,
    );
    assert.equal(
      getrfReachesZeroPivot([
        [1e-20, 1],
        [1, 1],
      ]),
      false,
    );
  });

  it("does not find an exactly singular matrix whose getrf leaves a residual singular, as numpy does not", () => {
    assert.equal(
      getrfReachesZeroPivot([
        [1, 2, 3],
        [4, 5, 6],
        [7, 8, 9],
      ]),
      false,
    );
  });

  it("decides nothing (false) once a pivot column holds a value that is not finite, nor for no matrix", () => {
    assert.equal(getrfReachesZeroPivot([]), false);
    assert.equal(
      getrfReachesZeroPivot([
        [1, Number.NaN],
        [1, Number.NaN],
      ]),
      false,
    );
    assert.equal(
      getrfReachesZeroPivot([
        [Number.POSITIVE_INFINITY, 0],
        [0, 0],
      ]),
      false,
    );
    assert.equal(getrfReachesZeroPivot(OVERFLOWING), false);
  });
});

describe("the worksheet functions refuse what numpy refuses", () => {
  it("MINVERSE, MSOLVE, MPOWER and MCOND refuse the issue's identical columns, and MDETERM answers 0", () => {
    expectAll([
      ["=MINVERSE({11,11;15,15})", "#NUM!"],
      ["=MDETERM({11,11;15,15})", 0],
      ["=MSOLVE({11,11;15,15},{1;2})", "#NUM!"],
      ["=MPOWER({11,11;15,15},-1)", "#NUM!"],
      ["=MCOND({11,11;15,15},1)", "#NUM!"],
      ['=MCOND({11,11;15,15},"inf")', "#NUM!"],
      ['=MCOND({11,11;15,15},"fro")', "#NUM!"],
      ["=MINVERSE({1,2,3;2,4,7;3,6,10})", "#NUM!"],
      ["=MDETERM({1,2,3;2,4,7;3,6,10})", 0],
    ]);
  });

  it("still inverts Hilbert matrices, however ill-conditioned", () => {
    Array.from({ length: LARGEST_HILBERT }, (_, n) => hilbert(n + 1)).forEach((h) => {
      const inverted = inverse(h, NUMPY_VERDICT);
      assert.ok(!isSpreadsheetErrorValue(inverted) && inverted.flat().every(Number.isFinite), `Hilbert ${h.length}`);
      assert.notEqual(determinant(h, NUMPY_VERDICT), 0, `Hilbert ${h.length}`);
    });
  });

  it("judges a pivot below sfmin as getf2 does, and MCOND keeps that verdict through its rescaled retry", () => {
    assert.ok(isNumError(solveSystem(DEPENDENT_BELOW_SFMIN, DEPENDENT_BELOW_SFMIN, NUMPY_VERDICT)));
    assert.ok(isNumError(conditionNumber(DEPENDENT_BELOW_SFMIN, 1)));
    assert.equal(determinant(DEPENDENT_BELOW_SFMIN, NUMPY_VERDICT), 0);
    const invertibleBelowSfmin = [
      [1 * BELOW_SFMIN, 2 * BELOW_SFMIN],
      [3 * BELOW_SFMIN, 4 * BELOW_SFMIN],
    ];
    const retried = conditionNumber(invertibleBelowSfmin, 1);
    assert.ok(typeof retried === "number" && Number.isFinite(retried), `MCOND of an invertible matrix below sfmin: ${String(retried)}`);
    // Its 1-norm overflows at its own scale, and centred, getrf would reach a 0 pivot that it does not reach as written.
    const singularOnlyCentred = conditionNumber(OVERFLOWS_UNTIL_CENTRED, 1);
    assert.ok(typeof singularOnlyCentred === "number" && Number.isFinite(singularOnlyCentred), `MCOND retried: ${String(singularOnlyCentred)}`);
  });

  it("leaves the engine's own verdict to the functions that do not mirror numpy", () => {
    assert.ok(!isSpreadsheetErrorValue(inverse(ISSUE_EXAMPLE)));
    assert.notEqual(determinant(ISSUE_EXAMPLE), 0);
    assert.ok(!isSpreadsheetErrorValue(solveSystem(ISSUE_EXAMPLE, [[1], [2]])));
  });
});

interface PivotCase {
  label: string;
  a: Matrix;
  singular: boolean;
  detIsZero: boolean;
  inverse: Matrix | null;
  cond1: number | null;
}

const isPivotCase = (value: unknown): value is PivotCase =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "label") === "string" &&
  Array.isArray(Reflect.get(value, "a")) &&
  typeof Reflect.get(value, "singular") === "boolean" &&
  typeof Reflect.get(value, "detIsZero") === "boolean";

const largestOf = (matrix: Matrix): number => Math.max(...matrix.flat().map(Math.abs));

function assertInverseNear(each: PivotCase, expected: Matrix, cond1: number): void {
  const actual = inverse(each.a, NUMPY_VERDICT);
  assert.ok(!isSpreadsheetErrorValue(actual), `${each.label}: MINVERSE of ${JSON.stringify(each.a)}`);
  const allowed = INVERSE_TOLERANCE * cond1 * largestOf(expected);
  expected.forEach((row, r) =>
    row.forEach((value, c) =>
      assert.ok(Math.abs((actual[r]?.[c] ?? Number.NaN) - value) <= allowed, `${each.label} [${r}][${c}] of ${JSON.stringify(each.a)}`),
    ),
  );
}

describe("singular exactly where getrf reaches an exact 0 pivot (scipy.linalg.lu_factor)", () => {
  const cases = referenceCases("singular-pivot-reference.json", isPivotCase);
  const ones = (n: number): Matrix => Array.from({ length: n }, () => [1]);

  it("getrfReachesZeroPivot agrees with getrf on every case", () => {
    cases.forEach((each) => assert.equal(getrfReachesZeroPivot(each.a), each.singular, `${each.label}: ${JSON.stringify(each.a)}`));
  });

  it("MINVERSE, MSOLVE, MPOWER, MCOND(·, 1) and MDETERM answer a matrix getrf does not find singular as before", () => {
    cases
      .filter((each) => !each.singular)
      .forEach((each) => {
        const where = `${each.label}: ${JSON.stringify(each.a)}`;
        assert.deepEqual(inverse(each.a, NUMPY_VERDICT), inverse(each.a), where);
        assert.deepEqual(determinant(each.a, NUMPY_VERDICT), determinant(each.a), where);
        assert.deepEqual(solveSystem(each.a, ones(each.a.length), NUMPY_VERDICT), solveSystem(each.a, ones(each.a.length)), where);
        assert.deepEqual(matrixPower(each.a, -1), inverse(each.a), where);
      });
  });

  it("MINVERSE, MSOLVE, MPOWER and MCOND(·, 1) are #NUM! for a singular matrix and MDETERM is 0, as numpy's det", () => {
    cases
      .filter((each) => each.singular)
      .forEach((each) => {
        const where = `${each.label}: ${JSON.stringify(each.a)}`;
        assert.ok(each.detIsZero, where);
        assert.ok(isNumError(inverse(each.a, NUMPY_VERDICT)), where);
        assert.ok(isNumError(solveSystem(each.a, ones(each.a.length), NUMPY_VERDICT)), where);
        assert.ok(isNumError(matrixPower(each.a, -1)), where);
        assert.ok(isNumError(conditionNumber(each.a, 1)), where);
        assert.equal(determinant(each.a, NUMPY_VERDICT), 0, where);
      });
  });

  it("the inverse of a well-conditioned matrix agrees with scipy's within its condition number", () => {
    cases.forEach((each) => {
      if (each.inverse !== null && each.cond1 !== null) assertInverseNear(each, each.inverse, each.cond1);
    });
  });
});
