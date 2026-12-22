// With x on both sides of a product, INTEG.TEXT applies each factor free of x to the integral of the rest where the body
// applies it to its side, the right side's first (constantSteps).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue } from "./formulaAnswers.ts";

type Point = [x: number, a: number, b: number, c: number];

const RELATIVE_TOLERANCE = 1e-12;
const TINY = 1e-200;
const HUGE = 1e200;
const TINIER = 1e-300;
const HUGER = 1e300;
const FAR_X = 300;
// The product of each point's three constants, written out rather than computed, which would underflow or overflow.
const SMALL_SCALE = 1e-100;
const LARGE_SCALE = 1e100;
// Term counts on either side of the cell's text limit, for the right-nested term below; past it INTEG.TEXT is #NUM!.
const TERMS_PAST_LIMIT = 74;
const TERMS_WITHIN_LIMIT = 72;

const integralOf = (body: string): string => String(formulaValue(`=INTEG.TEXT(LAMBDA(x, a, b, c, ${body}))`));
const at = (text: string, point: Point): unknown => formulaValue(`=LAMBDA(x, a, b, c, ${text})(${point.join(", ")})`);
const primitive = (x: number): number => (x - 1) * Math.exp(x);

function assertNear(value: unknown, expected: number, label: string): void {
  assert.ok(typeof value === "number" && Math.abs(value - expected) <= RELATIVE_TOLERANCE * Math.abs(expected), `${label}: ${String(value)}`);
}

/** F(2) − F(1) at the point's constants against `expected` times e²: F(1) is 0, as (x − 1)·EXP(x) is there. */
function assertDefinite(text: string, [, a, b, c]: Point, expected: number): void {
  const value = formulaValue(`=LAMBDA(x, a, b, c, ${text})(2, ${a}, ${b}, ${c}) - LAMBDA(x, a, b, c, ${text})(1, ${a}, ${b}, ${c})`);
  assertNear(value, expected * Math.exp(2), `${text} at ${[a, b, c].join(", ")}`);
}

const assertPrimitive = (text: string, point: Point, expected: number): void => assertNear(at(text, point), expected, `${text} at ${point.join(", ")}`);

describe("INTEG.TEXT's factors free of x on a product with x on both sides", () => {
  it("applies a right-nested side's factors innermost first, as the body does", () => {
    [1, -1].forEach((sign) => {
      const text = integralOf(sign > 0 ? "(a*x)*(b*(c*EXP(x)))" : "(a*x)*-(b*(c*EXP(x)))");
      assert.equal(text, sign > 0 ? "a*(b*(c*(x*EXP(x) - EXP(x))))" : "-(a*(b*(c*(x*EXP(x) - EXP(x)))))");
      assertDefinite(text, [2, TINY, TINY, HUGER], sign * SMALL_SCALE);
      assertDefinite(text, [2, HUGE, HUGE, TINIER], sign * LARGE_SCALE);
      assertPrimitive(text, [FAR_X, HUGER, TINY, TINY], sign * primitive(FAR_X) * SMALL_SCALE);
      assertPrimitive(text, [-FAR_X, TINIER, HUGE, HUGE], sign * primitive(-FAR_X) * LARGE_SCALE);
    });
  });

  it("applies a left chain's factors in the body's order after the integral", () => {
    const text = integralOf("a*x*b*c*EXP(x)");
    assert.equal(text, "a*(x*EXP(x) - EXP(x))*b*c");
    assertDefinite(text, [2, HUGER, TINY, TINY], SMALL_SCALE);
    assertDefinite(text, [2, TINIER, HUGE, HUGE], LARGE_SCALE);
    assertPrimitive(integralOf("a*x*b*EXP(x)"), [FAR_X, TINY, HUGE, 1], primitive(FAR_X));
    const signed = integralOf("-(a*x)*b*EXP(x)");
    assert.equal(signed, "-(a*(x*EXP(x) - EXP(x))*b)");
    assertPrimitive(signed, [FAR_X, TINY, HUGE, 1], -primitive(FAR_X));
  });

  it("keeps a part free of x whole and a single factor as before", () => {
    assert.equal(integralOf("x*(a*(a*(1/a))*(1/a))*EXP(x)"), "(x*EXP(x) - EXP(x))*(a*(a*(1/a))*(1/a))");
    assert.equal(integralOf("a*x*EXP(x)"), "a*(x*EXP(x) - EXP(x))");
  });

  it("writes a left chain as compactly as before, while right-nested factors cost parentheses", () => {
    const chain = Array.from({ length: TERMS_PAST_LIMIT }, () => "x^17*a*a*a*a*a*a*a*a*a*a*EXP(x)").join("+");
    assert.equal(formulaValue(`=ISTEXT(INTEG.TEXT(LAMBDA(x, a, ${chain})))`), true);
    const nested = (count: number): string => Array.from({ length: count }, () => `(x^17*a)*${"a*(".repeat(9)}EXP(x)${")".repeat(9)}`).join("+");
    assert.equal(formulaValue(`=ISTEXT(INTEG.TEXT(LAMBDA(x, a, ${nested(TERMS_WITHIN_LIMIT)})))`), true);
    assert.equal(formulaValue(`=INTEG.TEXT(LAMBDA(x, a, ${nested(TERMS_PAST_LIMIT)}))`), "#NUM!");
  });
});
