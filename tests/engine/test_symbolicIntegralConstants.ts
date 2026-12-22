// INTEG.TEXT applies a product's factors free of x one at a time, in the body's order, never multiplied together first.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue } from "./formulaAnswers.ts";

const integralOf = (body: string): unknown => formulaValue(`=INTEG.TEXT(LAMBDA(x, a, b, c, ${body}))`);
const definite = (text: string, constants: number[]): unknown =>
  formulaValue(`=LAMBDA(x, a, b, c, ${text})(2, ${constants.join(", ")}) - LAMBDA(x, a, b, c, ${text})(1, ${constants.join(", ")})`);

// Each in range alone, but a·b and a·b·c leave the double range.
const EXTREMES = [
  [1e-200, 1e-200, 1e300],
  [1e200, 1e200, 1e-300],
];

describe("INTEG.TEXT's factors free of x on a product with x on both sides", () => {
  it("applies them in turn, so the text has a value wherever their product with the integral does", () => {
    const text = String(integralOf("(a*x)*(b*(c*EXP(x)))"));
    assert.equal(text, "a*(b*(c*(x*EXP(x) - EXP(x))))");
    EXTREMES.forEach((constants) => {
      const value = definite(text, constants);
      assert.ok(typeof value === "number" && Number.isFinite(value) && value !== 0, `${constants.join(", ")}: ${String(value)}`);
    });
  });

  it("keeps a factor free of x whole, its own grouping included", () => {
    assert.equal(integralOf("x*(a*(a*(1/a))*(1/a))*EXP(x)"), "a*(a*(1/a))*(1/a)*(x*EXP(x) - EXP(x))");
    assert.equal(integralOf("a*x*b*SIN(x)"), "a*(b*(-(x*COS(x)) + SIN(x)))");
  });

  it("writes a single factor free of x as before", () => {
    assert.equal(integralOf("a*x*EXP(x)"), "a*(x*EXP(x) - EXP(x))");
    assert.equal(integralOf("x*a"), "1/2*x^2*a");
  });
});
