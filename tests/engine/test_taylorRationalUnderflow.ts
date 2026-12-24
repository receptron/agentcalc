/**
 * TAYLOR's +, −, · and / where a term or coefficient falls below the normal doubles: the plain recurrence keeps it as
 * rounded there, and a later division or a large factor lifts what it lost into normal coefficients. Such coefficients
 * are answered from bounded series, or #NUM! where the bound cannot vouch for them; coefficients the plain recurrence
 * formed without a loss stand as they were. References: tests/tools/generate_taylor_rational_underflow_reference.py.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledColumnBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import type { CellValue } from "../../src/engine/types.ts";

const VOUCHED = 2 ** -40;
// A reference's scale bounds every term its coefficient sums; a route keeping each term to VOUCHED stays within this.
const AGREEMENT = 2 ** -39;
// Half the gap between subnormal doubles, the most rounding to them may move a coefficient.
const SUBNORMAL_ROUNDING = 2 ** -1074;
// Most of the drawn formulas have an answer; a route refusing them wholesale must not pass.
const LEAST_ANSWERED_SHARE = 0.9;

const answerOf = (formula: string): CellValue[] => spilledColumnBeside(formula, [[0]]);

const isNumbers = (values: readonly CellValue[]): values is number[] => values.every((value) => typeof value === "number");

function assertCoefficients(formula: string, expected: readonly number[]): void {
  const got = answerOf(formula);
  assert.ok(isNumbers(got) && got.length === expected.length, `${formula}: ${JSON.stringify(got)}`);
  got.forEach((value, k) => {
    const close = Math.abs(value - (expected[k] ?? Number.NaN)) <= VOUCHED * Math.abs(expected[k] ?? 0);
    assert.ok(close, `${formula} coefficient ${k}: ${value} vs ${expected[k]}`);
  });
}

// x·x at 1E-200 keeps 0 for its constant 1E-400; the plain route read 1E-200/(x·x)'s quotient on from a lost term.
const RECOVERED: [string, number[]][] = [
  ["=TAYLOR(LAMBDA(x,x*x/x),1E-200,1)", [1e-200, 1]],
  ["=TAYLOR(LAMBDA(x,x^2/x),1E-200,1)", [1e-200, 1]],
  ["=TAYLOR(LAMBDA(x,-(x*x)/x),1E-200,1)", [-1e-200, -1]],
  ["=TAYLOR(LAMBDA(x,IF(TRUE,x*x,0)/x),1E-200,1)", [1e-200, 1]],
  ["=TAYLOR(LAMBDA(x,x*x/1E-200),1E-200,2)", [1e-200, 2, 1e200]],
  ["=TAYLOR(LAMBDA(x,(x*x)*1E200),1E-200,2)", [1e-200, 2, 1e200]],
  ["=TAYLOR(LAMBDA(x,(x*x)^2/(x*x*x)),1E-100,1)", [1e-100, 1]],
  ["=TAYLOR(LAMBDA(x,1E-300/(1E-150+1E-200*x)),0,2)", [1e-150, -1e-200, 1e-250]],
  ["=TAYLOR(LAMBDA(x,1E-200/(1E150+1E250*x)),0,1)", [0, -1e-250]],
  ["=TAYLOR(LAMBDA(x,1E200/(1E-100+(1E-200*x)*1E-200)),0,1)", [1e300, -1]],
  ["=TAYLOR(LAMBDA(x,1E-300/(x*x)),1E-160,1)", [1e20, -2e180]],
  ["=TAYLOR(LAMBDA(x,1E200*((x+3)/(x+3+1E-310*x^2))),0,2)", [1e200, 0, -1e-110 / 3]],
];

// Exact zeros, including those beside a tiny divisor start, and lossless cancellations stand as the plain route has them.
const UNCHANGED: [string, number[]][] = [
  ["=TAYLOR(LAMBDA(x,x/x),1E-200,2)", [1, 0, 0]],
  ["=TAYLOR(LAMBDA(x,x*x-x*x),1E-200,2)", [0, 0, 0]],
  ["=TAYLOR(LAMBDA(x,((2*x)*3-6*x)+x*x),1E-200,2)", [0, 2e-200, 1]],
  ["=TAYLOR(LAMBDA(x,((x/x)+(1E-180*x))*1E-180),-1E-150,2)", [1e-180, 0, 0]],
  ["=TAYLOR(LAMBDA(x,x^3/(0.5+x)),0,5)", [0, 0, 0, 2, -4, 8]],
  ["=TAYLOR(LAMBDA(x,x^3/(1E-200+x)),0,3)", [0, 0, 0, 1e200]],
  ["=TAYLOR(LAMBDA(x,(1E-300*x)/(1E-200+x)),0,3)", [0, 1e-100, -1e100, 1e300]],
  ["=TAYLOR(LAMBDA(x,(1E300+1E-40*x)/1),0,1)", [1e300, 1e-40]],
  ["=TAYLOR(LAMBDA(x,x^40/(1+1E8*x)),0,40)", [...Array.from({ length: 40 }, () => 0), 1]],
  ["=TAYLOR(LAMBDA(x,1/(1+1E10*x^2)),0,9)", [1, 0, -1e10, 0, 1e20, 0, -1e30, 0, 1e40, 0]],
  ["=TAYLOR(LAMBDA(x,(x*x)/(1+x)),1E-200,1)", [0, 2e-200]],
  ["=TAYLOR(LAMBDA(x,SINH(4)+(SQRT(4+(x+1.5)^2))^2),0.97,3)", [37.39081719712775, 4.94, 1.0000000000000002, 0]],
];

// The bounds are independent, so a cancellation between correlated tiny terms cannot be vouched for.
const REFUSED = [
  "=TAYLOR(LAMBDA(x,x*x/x),1E-200,2)",
  "=TAYLOR(LAMBDA(x,x^2/x),1E-200,2)",
  "=TAYLOR(LAMBDA(x,(x*x)/(x+x^2)),1E-200,2)",
  "=TAYLOR(LAMBDA(x,(x*x)/(x*x)),1E-160,1)",
  "=TAYLOR(LAMBDA(x,1E-20/(x*x)),1E-160,1)",
];

interface ReferenceCase {
  formula: string;
  reference: number[];
  scale: number[];
}

const isNumberList = (value: unknown): value is number[] => Array.isArray(value) && value.every((entry) => typeof entry === "number");

const isReferenceCase = (value: unknown): value is ReferenceCase =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "formula") === "string" &&
  isNumberList(Reflect.get(value, "reference")) &&
  isNumberList(Reflect.get(value, "scale"));

/** Whether the answer is #NUM!, or every coefficient within the agreement of its scale (and subnormal rounding). */
function agrees({ formula, reference, scale }: ReferenceCase): "answered" | "refused" {
  const got = answerOf(formula);
  if (!isNumbers(got)) {
    assert.deepEqual(got, ["#NUM!"], formula);
    return "refused";
  }
  got.forEach((value, k) => {
    const allowed = AGREEMENT * (scale[k] ?? 0) + SUBNORMAL_ROUNDING;
    assert.ok(Math.abs(value - (reference[k] ?? Number.NaN)) <= allowed, `${formula} coefficient ${k}: ${value} vs ${reference[k]}`);
  });
  return "answered";
}

describe("TAYLOR keeps rational arithmetic from underflow", () => {
  it("answers coefficients the plain recurrence lost to underflow from the bounded route", () => {
    RECOVERED.forEach(([formula, expected]) => assertCoefficients(formula, expected));
  });

  it("keeps coefficients the plain recurrence formed without a loss", () => {
    UNCHANGED.forEach(([formula, expected]) => assert.deepEqual(answerOf(formula), expected, formula));
  });

  it("is #NUM! where the bounded route cannot vouch for a coefficient", () => {
    REFUSED.forEach((formula) => assert.deepEqual(answerOf(formula), ["#NUM!"], formula));
  });

  it("agrees with mpmath on drawn formulas, or is #NUM!", () => {
    const cases = referenceCases("taylor-rational-underflow-reference.json", isReferenceCase);
    const answered = cases.map(agrees).filter((outcome) => outcome === "answered").length;
    assert.ok(answered >= LEAST_ANSWERED_SHARE * cases.length, `answered ${answered} of ${cases.length}`);
  });
});
