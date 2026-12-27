/**
 * TAYLOR of a function whose coefficient is below the normal doubles, read by a later large factor (#737): the function
 * rightly answers 0 or a subnormal there, and a consumer that lifts it keeps its plain answer only within the function's
 * scaled bound, so it answers #NUM! where that lift would be wrong. A structural zero, which the scaled route shows exact,
 * stays exact.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { functionView } from "../../src/engine/functions/taylor-function-bounds.ts";
import { plainValue } from "../../src/engine/functions/scaledNumber.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";

const LIMIT = 2 ** -40;
const NUM = ["#NUM!"];
const LARGE = 1e300;

const answerOf = (body: string, order: number): unknown[] => spilledColumnBeside(`=TAYLOR(LAMBDA(x,${body}),0,${order})`, [[0]]);
const factorial = (k: number): number => Array.from({ length: k }, (_, i) => i + 1).reduce((product, i) => product * i, 1);
const isNear = (value: unknown, expected: number): boolean => typeof value === "number" && Math.abs(value - expected) <= LIMIT * Math.abs(expected);

/** Checks an answer against a function's known coefficients times LARGE: exact zeros exactly, the rest within the limit. */
function assertLifted(body: string, coefficients: readonly number[]): void {
  const answer = answerOf(body, coefficients.length - 1);
  assert.equal(answer.length, coefficients.length, `${body}: ${JSON.stringify(answer)}`);
  coefficients.forEach((coefficient, k) => {
    const message = `${body} at k = ${k}: ${JSON.stringify(answer[k])}`;
    assert.ok(coefficient === 0 ? answer[k] === 0 : isNear(answer[k], LARGE * coefficient), message);
  });
}

describe("TAYLOR of a function's coefficient below the normal doubles, lifted by a later factor (#737)", () => {
  // The issue's four formulas: each answered a wrong 0 for a coefficient whose true value is a normal double.
  ["1E300*EXP(-800+x)", "1E300*SIN(1E-200*x)", "1E300*LN(1+1E-200*x)", "1E300*LN(1E-100+1E-250*x)"].forEach((body, i) => {
    it(`refuses ${body}`, () => assert.deepEqual(answerOf(body, [1, 3, 2, 3][i] ?? 0), NUM));
  });

  it("refuses the lift whichever side or operation reads the function", () => {
    ["EXP(-800+x)*1E300", "EXP(-800+x)/1E-300", "1E300*SIN(1E-200*x)+1", "SINH(1E-200*x)*1E300", "COSH(1E-200*x)*1E300", "COS(1E-200*x)*1E300"].forEach(
      (body) => assert.deepEqual(answerOf(body, 3), NUM, body),
    );
  });

  // e^(−745) is a subnormal with few digits; its plain product with the factor kept those few as if exact.
  it("refuses a lifted subnormal coefficient", () => assert.deepEqual(answerOf("1E300*EXP(-745+x)", 1), NUM));

  it("keeps structural zeros exact", () => {
    const sine = [0, 1, 0, -1 / 6, 0, 1 / 120, 0];
    assertLifted("1E300*SIN(x)", sine);
    assertLifted(
      "1E300*COS(x)",
      sine.map((_, k) => (k % 2 === 0 ? (-1) ** (k / 2) / factorial(k) : 0)),
    );
    assertLifted(
      "1E300*SINH(x)",
      sine.map((_, k) => (k % 2 === 1 ? 1 / factorial(k) : 0)),
    );
    assertLifted(
      "1E300*COSH(x)",
      sine.map((_, k) => (k % 2 === 0 ? 1 / factorial(k) : 0)),
    );
    assertLifted("1E300*EXP(1)", [Math.E, 0, 0, 0, 0]);
    assertLifted("1E300*LN(2)", [Math.LN2, 0, 0, 0]);
  });

  it("keeps a coefficient past the scaled route's range, which no lift by doubles brings back", () => {
    assert.deepEqual(answerOf("1E300*EXP(-1E6)", 2), [0, 0, 0]);
    assert.deepEqual(answerOf("1E300*EXP(-1E6+x)", 2), [0, 0, 0]);
  });

  it("keeps a lift the bound vouches for", () => {
    const answer = answerOf("1E10*EXP(-700+x)", 1);
    assert.ok(
      answer.every((value) => isNear(value, 1e10 * Math.exp(-700))),
      JSON.stringify(answer),
    );
  });
});

describe("functionView", () => {
  it("is null for a rule with no bounded route, a call of another arity or a series with nothing below the normal doubles", () => {
    assert.equal(functionView("TAN", [[0, 1, 0]], [0, 1, 0]), null);
    assert.equal(functionView("EXP", [], [1, 0]), null);
    assert.equal(
      functionView(
        "EXP",
        [
          [0, 1],
          [0, 1],
        ],
        [1, 1],
      ),
      null,
    );
    assert.equal(functionView("EXP", [[1, 1]], [Math.E, Math.E]), null);
  });

  it("is null where an input is no finite number or LN is not defined", () => {
    assert.equal(functionView("EXP", [[Number.NaN, 1]], [0, 0]), null);
    assert.equal(functionView("LN", [[-1, 1]], [0, 0]), null);
    assert.equal(functionView("LN", [[0, 1]], [0, 0]), null);
  });

  it("trusts a structural zero and a normal coefficient, and bounds a lost one", () => {
    const view = functionView("SIN", [[0, 1e-200, 0, 0]], [0, 1e-200, 0, 0]);
    assert.ok(view !== null);
    assert.deepEqual(view.trusted, [true, true, true, false]);
    const bounds = view.bounds();
    assert.deepEqual(
      bounds.slice(0, 3).map(({ value }) => plainValue(value)),
      [0, 1e-200, 0],
    );
    assert.equal(bounds[3]?.value.mantissa === 0, false);
  });

  it("bounds a subnormal coefficient and trusts one the route cannot bound", () => {
    assert.deepEqual(functionView("EXP", [[-745, 1]], [Math.exp(-745), Math.exp(-745)])?.trusted, [false, false]);
    assert.deepEqual(functionView("EXP", [[-1e6, 1]], [0, 0])?.trusted, [true, true]);
  });
});
