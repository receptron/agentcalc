/**
 * TAYLOR of a function whose coefficient is below the normal doubles, read by a later large factor (#737): the function
 * rightly answers 0 or a subnormal there, and a consumer that lifts it keeps its plain answer only within the function's
 * scaled bound, so it answers #NUM! where that lift would be wrong. A structural zero, which the scaled route shows exact,
 * stays exact.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { functionView, hasBoundedRoute } from "../../src/engine/functions/taylor-function-bounds.ts";
import { plainValue } from "../../src/engine/functions/scaledNumber.ts";
import { expSeries, sineCosine } from "../../src/engine/functions/taylor-series-math.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";
import { ExprStore } from "../../src/engine/functions/symbolic-expression.ts";
import { parseBody } from "../../src/engine/functions/symbolic-parse.ts";
import { taylorCoefficients } from "../../src/engine/functions/taylor-mode.ts";

const LIMIT = 2 ** -40;
const NUM = ["#NUM!"];
const LARGE = 1e300;

const answerOf = (body: string, order: number): unknown[] => spilledColumnBeside(`=TAYLOR(LAMBDA(x,${body}),0,${order})`, [[0]]);
const factorial = (k: number): number => Array.from({ length: k }, (_, i) => i + 1).reduce((product, i) => product * i, 1);
const isNear = (value: unknown, expected: number): boolean => typeof value === "number" && Math.abs(value - expected) <= LIMIT * Math.abs(expected);

/** The names a LAMBDA body read from the worksheet while TAYLOR worked it at 0 to order 1. */
function namesRead(body: string): string[] {
  const node = parseBody(body, ["x"], new ExprStore());
  assert.ok(node !== null, body);
  const read: string[] = [];
  taylorCoefficients(node, { variable: "x", x0: 0, order: 1, constantValue: (text) => (read.push(text), 1) });
  return read;
}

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

  // The cosine partner's x² underflowed, and the large x³ term lifted that loss into a bound that excludes 0 at x⁵.
  it("refuses a lost coefficient whose bound reaches normal sizes but excludes 0", () =>
    assert.deepEqual(answerOf("1E300*SIN(2^-550*x+5*2^200*x^3+2^-900*x^5)", 5), NUM));

  // A 0 from a cancellation of normal-sized terms holds the recurrence's own rounding, which stands as on main.
  it("keeps a zero from a cancellation", () => {
    assert.equal(answerOf("1E300*LN(4E-100+4E-100*x+2E-100*x^2)", 3)[2], 0);
    assert.equal(answerOf("EXP(LN(3+x^2))*EXP(25)", 3)[3], 0);
  });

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

  // e^(−709) is below the normal doubles, so the call's view carries it; the bound keeps the lifted plain answer.
  it("keeps a lift the bound vouches for", () => {
    const answer = answerOf("1E300*EXP(-709+x)", 1);
    assert.equal(answer.length, 2, JSON.stringify(answer));
    assert.ok(
      answer.every((value) => isNear(value, 1e300 * Math.exp(-709))),
      JSON.stringify(answer),
    );
  });

  // Main's reading, every call's coefficients taken as exact, refused this product; the function's bound alone would not.
  it("keeps every refusal the plain reading makes", () => assert.deepEqual(answerOf("EXP(-744.2+x)*(0.65+0.65*x)", 1), NUM));
});

describe("TAYLOR's guard reading a function's lost coefficient through other nodes (#737)", () => {
  it("refuses the lift through every node that forwards or forms its view", () => {
    ["(EXP(-800+x)+0)", "(EXP(-800+x)-0)", "IF(1,EXP(-800+x),0)", "(-EXP(-800+x))", "EXP(-800+x)^1", "POWER(EXP(-800+x),1)"].forEach((call) =>
      assert.deepEqual(answerOf(`1E300*${call}`, 1), NUM, call),
    );
  });

  // A call's bound carries its route's allowance, so a near cancellation against it, by an equal call or a normal
  // operand, is refused: conservative, as the guard's bounds hold no correlation.
  // The route's radius for a coefficient its own recurrence nearly cancelled is too wide to vouch for it, so a consumer
  // refuses it even where it changes nothing: conservative.
  it("refuses a near cancellation inside a function once a consumer reads it", () => {
    const call = "EXP(2^-500*x-(2^-1001-2^-1040)*x^2)";
    assert.deepEqual(answerOf(call, 2), [1, 2 ** -500, 2 ** -1040]);
    assert.deepEqual(answerOf(`${call}+0`, 2), NUM);
  });

  it("refuses a whole power whose carried relative bound repeated squaring widens", () => {
    assert.deepEqual(answerOf("(SIN(2^-1023)*2^1023)^64", 1), [1, 0]);
    assert.deepEqual(answerOf("((SIN(2^-1023)*2^1023)^64)^64", 1), NUM);
  });

  // A refused IF condition makes the IF an error, so a comparison answers its leftmost error, as main does for a refused
  // operation in the same place.
  it("orders errors around a refused condition as for a refused operation", () => {
    const answerBeside = (body: string): unknown[] => spilledColumnBeside(`=TAYLOR(LAMBDA(x,${body}),0,1)`, [["text"]]);
    const arm = ",1E-200*1E-200*1E300,0)";
    assert.deepEqual(answerBeside(`A1=IF(1E300*(1E-200*1E-200*x)+1${arm}`), ["#VALUE!"]);
    assert.deepEqual(answerBeside(`A1=IF(1E300*EXP(-800+x)+1${arm}`), ["#VALUE!"]);
  });

  it("refuses a consumer's cancellation of two lost coefficients", () => {
    assert.deepEqual(answerOf("EXP(-709+x)-EXP(-709+x)", 1), NUM);
    assert.deepEqual(answerOf("SIN(1E-308*x)+SIN(-1E-308*x)", 1), NUM);
    assert.deepEqual(answerOf("2^-1022-SIN(2^-1022-2^-1042+x)", 1), NUM);
  });

  // A carried bound is carried however small: a quotient's steps, or a chain of factors, can lift it from any depth.
  it("refuses a lift from deep below the doubles", () => {
    assert.deepEqual(answerOf("EXP(-5800)/(1E-300+x)", 7), NUM);
    assert.deepEqual(answerOf("EXP(-5800+x)*1E300*1E300*1E300*1E300*1E300*1E300*1E300*1E300", 1), NUM);
  });

  // Where a product or whole power of a carried bound leaves the exponent range the bounded steps take in, it is refused:
  // conservative, as the true coefficients here round to 0.
  it("refuses a carried bound whose products leave the bounded range", () => {
    ["1*EXP(-726500+1E-200*x)", "EXP(-400000+x)^4", "1*(EXP(-400000+x)^2)", "(EXP(-800+x)^64)^64"].forEach((body) =>
      assert.deepEqual(answerOf(body, 1), NUM, body),
    );
  });

  it("does not evaluate an IF's left-out arm for a call's view", () => {
    assert.deepEqual(namesRead("1+IF(0,EXP(A1+x))"), []);
    assert.deepEqual(namesRead("1+IF(1,EXP(A1+x))"), ["A1"]);
  });

  // e^(−745) is a subnormal with few digits; its plain product with the factor kept those few as if exact.
});

describe("TAYLOR keeping a function's lost coefficient its own route bounds (#737)", () => {
  // Each route's sign and parity decide these; the circular and hyperbolic recurrences differ in both.
  [
    ["1*SINH(2^-350*x)", 3, 2 ** -1050 / 6],
    ["1*SIN(2^-350*x)", 3, -(2 ** -1050) / 6],
    ["1*COSH(2^-525*x)", 2, 2 ** -1051],
    ["1*COS(2^-525*x)", 2, -(2 ** -1051)],
  ].forEach(([body, order, last]) => {
    it(`keeps ${String(body)}'s subnormal coefficient`, () => assert.deepEqual(answerOf(String(body), Number(order)).at(-1), last));
  });

  // A product taints every coefficient from its first tainted operand index on: #618's prefix rule, left to #802.
  it("refuses an independent cancellation after two products, and keeps it after one", () => {
    assert.deepEqual(answerOf("SIN(2^-1023*x+x^2)*2*3-6*x^2", 2), NUM);
    assert.deepEqual(answerOf("SIN(2^-1023*x+x^2)*6-6*x^2", 2), [0, 2 ** -1023 * 6, 0]);
  });
});

describe("hasBoundedRoute", () => {
  // calledView asks this before evaluating a call's arguments, so an IF's left-out arm is never evaluated for a view.
  it("names the rules with a bounded route, and no other call", () => {
    const routed = ["EXP", "LN", "SIN", "COS", "SINH", "COSH"];
    assert.deepEqual(routed.filter(hasBoundedRoute), routed);
    assert.deepEqual(["IF", "POWER", "TAN", "LOG", "toString", "constructor"].filter(hasBoundedRoute), []);
  });

  it("gives functionView no rule for an inherited name", () =>
    ["toString", "constructor", "__proto__"].forEach((name) => assert.equal(functionView(name, [[1, 0]], [1, 0]), null, name)));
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

  it("bounds a 0 whose bound reaches normal sizes but excludes 0", () => {
    const a = [0, 2 ** -550, 0, 5 * 2 ** 200, 0, 2 ** -900];
    const plain = sineCosine(a, false).sine;
    assert.equal(plain[5], 0);
    assert.equal(functionView("SIN", [a], plain)?.trusted[5], false);
  });

  // An exact cancellation below the normal doubles is bounded too: the route cannot tell it from underflow.
  it("bounds a 0 whose bound lies wholly below the normal doubles, though it holds 0", () => {
    const a = [0, 2 ** -500, -(2 ** -1001)];
    const plain = expSeries(a);
    assert.equal(plain[2], 0);
    assert.equal(functionView("EXP", [a], plain)?.trusted[2], false);
  });

  it("trusts a 0 whose bound holds 0 at normal sizes", () => {
    assert.deepEqual(functionView("LN", [[4e-100, 4e-100, 2e-100]], [Math.log(4e-100), 1, 0])?.trusted, [true, true, true]);
  });

  it("bounds a subnormal coefficient and trusts one the route cannot bound", () => {
    assert.deepEqual(functionView("EXP", [[-745, 1]], [Math.exp(-745), Math.exp(-745)])?.trusted, [false, false]);
    assert.deepEqual(functionView("EXP", [[-1e6, 1]], [0, 0])?.trusted, [true, true]);
  });

  it("is null for EXP whose start is past the exact reduction", () => {
    assert.equal(functionView("EXP", [[-2e6, 1]], [0, 0]), null);
  });
});
