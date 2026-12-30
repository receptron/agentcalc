// BAYES.ABTEST's probability where an arm's α is whole and summable, against the exact finite sum taken at more digits
// than the largest shape's magnitude (tests/tools/generate_bayes_exact_sum_reference.py), counts up to where
// ln B(αA, βA) is of order the counts themselves, and small mirrored tails, which the engine takes from its quadrature.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { logBetaShiftRatio } from "../../src/engine/functions/beta-shift-ratio-math.ts";

// The first term's logarithm is a sum of parts as large as itself, so its rounding is a few ulps of that magnitude;
// each later term adds a few roundings of a product.
const EXACT_SUM_AGREEMENT = 1e-11;
// A sum of subnormal terms is held to a few units of the smallest double, the grid it rounds on.
const SUBNORMAL_UNITS = 8;
const agreement = (reference: number): number => Math.max(EXACT_SUM_AGREEMENT * reference, SUBNORMAL_UNITS * Number.MIN_VALUE);
// The large-count quadrature holds a small mirrored tail to fewer digits than the exact sum or the ordinary quadrature.
const LARGE_COUNT_QUADRATURE_AGREEMENT = 1e-9;
// The shift ratio's error is a few ulps of its largest part; on these rows that part is no larger than the answer or 1.
const SHIFT_RATIO_ULPS = 4;

interface ExactSumCase {
  formula: string;
  expected: number[];
  largeCountQuadrature?: boolean;
}

const isNumberList = (value: unknown): value is number[] => Array.isArray(value) && value.every((entry) => typeof entry === "number");

const isExactSumCase = (value: unknown): value is ExactSumCase => {
  if (!isObject(value)) return false;
  const largeCount: unknown = Reflect.get(value, "largeCountQuadrature");
  return typeof Reflect.get(value, "formula") === "string" && isNumberList(Reflect.get(value, "expected")) && (largeCount === undefined || largeCount === true);
};

interface ShiftRatioCase {
  shapes: [number, number, number];
  expected: number;
}

const isShiftRatioCase = (value: unknown): value is ShiftRatioCase => {
  if (!isObject(value)) return false;
  const shapes: unknown = Reflect.get(value, "shapes");
  return isNumberList(shapes) && shapes.length === 3 && typeof Reflect.get(value, "expected") === "number";
};

describe("BAYES.ABTEST's exact sum against mpmath", () => {
  referenceCases("bayes-exact-sum-reference.json", isExactSumCase).forEach(({ formula, expected: [expected], largeCountQuadrature }) => {
    it(formula, () => {
      const [found] = spilledBeside(formula, [[0]]).flat();
      const reference = expected ?? Number.NaN;
      const tolerance = largeCountQuadrature ? LARGE_COUNT_QUADRATURE_AGREEMENT * reference : agreement(reference);
      assert.ok(typeof found === "number" && Math.abs(found - reference) <= tolerance, `${String(found)} vs ${reference}`);
    });
  });
});

// A's β of 1E-310 puts its tail past the largest double, where the quadrature answers no number.
const UNPLACED_TAIL = "=BAYES.ABTEST(0,0,10000,10001,1,1E-310)";

describe("BAYES.ABTEST's mirrored route where the quadrature cannot place an arm", () => {
  it(UNPLACED_TAIL, () => {
    const found = formulaValue(UNPLACED_TAIL);
    assert.ok(typeof found === "number" && found >= 0 && found < 1, String(found));
  });
});

describe("logBetaShiftRatio against four loggammas in mpmath", () => {
  referenceCases("beta-shift-ratio-reference.json", isShiftRatioCase).forEach(({ shapes: [q, p, r], expected }) => {
    it(`ln[B(${q}, ${p} + ${r}) / B(${q}, ${p})]`, () => {
      const found = logBetaShiftRatio(q, p, r);
      const tolerance = SHIFT_RATIO_ULPS * Number.EPSILON * Math.max(1, Math.abs(expected));
      assert.ok(Math.abs(found - expected) <= tolerance, `${found} vs ${expected}`);
    });
  });
});
