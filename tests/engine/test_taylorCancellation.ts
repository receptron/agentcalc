/**
 * A TAYLOR coefficient formed by terms that nearly cancel is exact to the rounding of those terms, not of itself, as
 * the docs say. References from tests/tools/generate_taylor_cancellation_reference.py (mpmath from the doubles the
 * literals round to): the coefficient and the size of the larger term.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledColumnBeside } from "./formulaAnswers.ts";

// A few dozen roundings of the terms' size: the chain rule's products and sums at order two.
const TERMS_ROUNDING = 64 * Number.EPSILON;

const CASES: [string, number, number][] = [
  ["SEC(0.5+x-1.4615463507000164*x^2)", 6.260836858650505e-17, 0.9098248359557383],
  ["1/COS(0.5+x-1.4615463507000164*x^2)", 6.260836858650505e-17, 0.9098248359557383],
  ["SIN(0.5+x+0.27315124492189526*x^2)", -1.2767323949305229e-17, 0.2397127693021015],
  ["SEC(0.5+7.74596669241483E152*x-8.76927810420009E305*x^2)", 6.531186801594358e289, 5.4589490157344246e305],
];

describe("a coefficient whose chain-rule terms nearly cancel", () => {
  CASES.forEach(([inner, coefficient, termSize]) => {
    it(`${inner}: x² within the rounding of its terms`, () => {
      const spill = spilledColumnBeside(`=TAYLOR(LAMBDA(x,${inner}),0,2)`, [[0]]).map(Number);
      const error = Math.abs((spill[2] ?? NaN) - coefficient);
      assert.ok(error <= TERMS_ROUNDING * termSize, `${JSON.stringify(spill)} against ${coefficient}`);
    });
  });

  it("can miss a small coefficient by more than itself, the limit the docs state", () => {
    const [inner, coefficient] = CASES[0] ?? ["", 0];
    const spill = spilledColumnBeside(`=TAYLOR(LAMBDA(x,${inner}),0,2)`, [[0]]).map(Number);
    assert.ok(Math.abs((spill[2] ?? NaN) - coefficient) > Math.abs(coefficient), JSON.stringify(spill));
  });
});
