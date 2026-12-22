// INTEG.TEXT multiplies a product's factors free of x as the body groups them, not all together in another order.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue } from "./formulaAnswers.ts";

const integralOf = (body: string): unknown => formulaValue(`=INTEG.TEXT(LAMBDA(x, a, b, c, ${body}))`);
const definite = (text: string, constants: number[]): unknown =>
  formulaValue(`=LAMBDA(x, a, b, c, ${text})(2, ${constants.join(", ")}) - LAMBDA(x, a, b, c, ${text})(1, ${constants.join(", ")})`);

// ∫ from 1 to 2 of x·EXP(x) is e², so each text below is e² times the product of its constants.
const SCALE = 1e100;
const RELATIVE_TOLERANCE = 1e-12;

function assertScaledSquare(text: string, constants: number[], scale: number): void {
  const value = definite(text, constants);
  const expected = Math.exp(2) * scale;
  assert.ok(typeof value === "number" && Math.abs(value - expected) <= RELATIVE_TOLERANCE * Math.abs(expected), `${constants.join(", ")}: ${String(value)}`);
}

describe("INTEG.TEXT's factors free of x on a product with x on both sides", () => {
  it("groups them as the body does where the body nests them to the right", () => {
    const text = String(integralOf("(a*x)*(b*(c*EXP(x)))"));
    assert.equal(text, "a*(b*c)*(x*EXP(x) - EXP(x))");
    assertScaledSquare(text, [1e-200, 1e-200, 1e300], 1 / SCALE);
    assertScaledSquare(text, [1e200, 1e200, 1e-300], SCALE);
  });

  it("keeps the body's order where it applies them to the left, in turn", () => {
    const text = String(integralOf("a*x*b*c*EXP(x)"));
    assert.equal(text, "a*b*c*(x*EXP(x) - EXP(x))");
    assertScaledSquare(text, [1e300, 1e-200, 1e-200], 1 / SCALE);
    assertScaledSquare(text, [1e-300, 1e200, 1e200], SCALE);
    assert.equal(integralOf("-(a*x)*b*EXP(x)"), "-(a*b*(x*EXP(x) - EXP(x)))");
  });

  it("keeps a factor free of x whole, and a single one as before", () => {
    assert.equal(integralOf("x*(a*(a*(1/a))*(1/a))*EXP(x)"), "a*(a*(1/a))*(1/a)*(x*EXP(x) - EXP(x))");
    assert.equal(integralOf("a*x*EXP(x)"), "a*(x*EXP(x) - EXP(x))");
  });
});
