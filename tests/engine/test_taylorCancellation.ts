/**
 * These TAYLOR coefficients, formed by terms that nearly cancel, are within the rounding of those terms, not of
 * themselves, as the docs say such a coefficient can be. References from tests/tools/generate_taylor_cancellation_reference.py (mpmath from the doubles the
 * worksheet reads the literals as): the coefficient and the size of the larger term.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledColumnBeside } from "./formulaAnswers.ts";

// A few dozen roundings of the terms' size: the chain rule's products and sums at order two.
const TERMS_ROUNDING = 64 * Number.EPSILON;

const CASES: [string, number, number][] = [
  ["SEC(0.5+x-1.46154635070001*x^2)", 4.071122493688593e-15, 0.9098248359557383],
  ["1/COS(0.5+x-1.46154635070001*x^2)", 4.071122493688593e-15, 0.9098248359557383],
  ["SIN(0.5+x+0.273151244921895*x^2)", -2.0762979719334987e-16, 0.2397127693021015],
  ["SEC(0.5+7.74596669241483E152*x-8.76927810420009E305*x^2)", 6.531186801594358e289, 5.4589490157344246e305],
];
// Its x² is 0.5 + 100000001·99999999 − 1E16 = −0.5; the product rounds to 1E16 and the sum answers 0.5.
const CANCELLING_PRODUCT: [string, number, number] = ["(1+100000001*x+0.5*x^2)*(1+99999999*x-1E16*x^2)", -0.5, 1e16];

const secondCoefficient = (inner: string): number => Number(spilledColumnBeside(`=TAYLOR(LAMBDA(x,${inner}),0,2)`, [[0]])[2]);

describe("a coefficient whose terms nearly cancel", () => {
  [...CASES, CANCELLING_PRODUCT].forEach(([inner, coefficient, termSize]) => {
    it(`${inner}: x² within the rounding of its terms`, () => {
      const error = Math.abs(secondCoefficient(inner) - coefficient);
      assert.ok(error <= TERMS_ROUNDING * termSize, `${secondCoefficient(inner)} against ${coefficient}`);
    });
  });

  it("can miss a small coefficient by more than itself, the limit the docs state", () => {
    const [inner, coefficient] = CANCELLING_PRODUCT;
    assert.equal(secondCoefficient(inner), -coefficient);
  });
});
