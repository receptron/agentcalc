/**
 * Which LAMBDA arguments TAYLOR counts as exact polynomials, the only arguments whose sine or cosine it recovers past an
 * overflow: each form it permits, and each near miss it must refuse because a rounded operation forms a coefficient or
 * the argument is no polynomial written term by term.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ExprStore } from "../../src/engine/functions/symbolic-expression.ts";
import { parseBody } from "../../src/engine/functions/symbolic-parse.ts";
import { isExactPolynomial } from "../../src/engine/functions/taylor-exact-polynomial.ts";

function exactness(body: string, variable = "x"): boolean {
  const node = parseBody(body, [variable], new ExprStore());
  assert.ok(node !== null, `${body} parses`);
  return isExactPolynomial(node, variable);
}

const PERMITTED = [
  "1",
  "-2.5",
  "x",
  "X",
  "x^2",
  "x^(3)",
  "1E308*x^2",
  "x^2*1E308",
  "1E308*x",
  "x*7",
  "-1E308*x^2",
  "x*-2",
  "-x",
  "--x",
  "-(3*x^2)",
  "1+x",
  "1-x",
  "1+2*x-3*x^2+4*x^3",
  "1E308*x^2+1",
  "x^5+x",
  "(1+x)+x^2",
  "0.5+1E154*x-1.07E308*x^2",
  "x^9007199254740991",
];

const REFUSED: [string, string][] = [
  ["x^2+x^2", "a power written twice"],
  ["1+x+2", "two constants"],
  ["x+1*x", "the variable twice"],
  ["2*3*x", "a product of literals"],
  ["(2*3)*x", "a product of literals"],
  ["x*2*3", "a product of literals"],
  ["(1+2)*x", "a sum times the variable"],
  ["(1E180+2E154)*x", "a sum times the variable"],
  ["x*x", "the variable times itself"],
  ["x^2*x", "a power times the variable"],
  ["x^2.5", "a fractional power"],
  ["x^-1", "a negative power"],
  ["x^0", "the zeroth power"],
  ["x^(1+1)", "a power written as a sum"],
  ["x^9007199254740992", "a power past the safe integers"],
  ["2^x", "the variable as an exponent"],
  ["(-x)^2", "a power of a negated variable"],
  ["1+(x+x^2)", "a sum nested as a right operand"],
  ["1-(x-x^2)", "a difference nested as a right operand"],
  ["x/2", "a quotient"],
  ["2/x", "a quotient"],
  ["(1E180*x+2E154*x)-1E180*x+1E308*x^2", "a slope summed and cancelled"],
  ["1E-200*x*1E-200*1E300*1E255+1E308*x^2", "a slope formed by products that underflow"],
  ["SIN(x)", "a call"],
  ["y", "another name"],
  ["y*x", "another name times the variable"],
  ["A1*x", "a cell reference"],
  ["x>1", "a comparison"],
];

describe("an exact polynomial argument", () => {
  PERMITTED.forEach((body) => {
    it(`permits ${body}`, () => assert.equal(exactness(body), true));
  });
  REFUSED.forEach(([body, why]) => {
    it(`refuses ${body}: ${why}`, () => assert.equal(exactness(body), false));
  });
  it("reads only the named variable", () => {
    assert.equal(exactness("t^2+3*t", "t"), true);
    assert.equal(exactness("x^2", "t"), false);
  });
});
