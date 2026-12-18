// DERIV.TEXT writes TANH's derivative through SECH, which falls to 0 where COSH overflows: the text stays finite at
// every x a double holds, as TANH's derivatives are. The generated check draws x and the order; rerun one seed with
// DERIV_TANH_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue } from "./formulaAnswers.ts";
import { forTrials, pick } from "./seededRandom.ts";

const SEED = Number(process.env["DERIV_TANH_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 120;
const ORDERS = [1, 2, 3, 4];
// The spread reaches well past where COSH overflows, on both sides.
const X_SPREAD = 2000;
const AGREEMENT = 1e-12;
// Nested this deep, SECH written twice passes Excel's longest formula (FORMULA_NESTING) or cell text (LONG_NESTING),
// and the power does not.
const FORMULA_NESTING = 35;
const LONG_NESTING = 70;
const MAX_FORMULA_LENGTH = 8192;
const MAX_TEXT_LENGTH = 32_767;

const derivativeAt = (body: string, order: number, x: number): unknown =>
  formulaValue(`=LAMBDA(x, ${String(formulaValue(`=DERIV.TEXT(LAMBDA(x, ${body}), , ${order})`))})(${x})`);

describe("DERIV.TEXT of TANH", () => {
  it("writes the first derivative as SECH(x)^2, and a scaled one as a product of SECH(x) twice", () => {
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(x, TANH(x)))"), "SECH(x)^2");
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(x, TANH(2*x + 1)))"), "2*SECH(2*x + 1)*SECH(2*x + 1)");
  });

  // s·sech²(g) is a normal double where sech²(g) alone is not, which the engine flushes to 0; read left to right, the
  // scale meets each SECH(g) first. ln(s·sech²(g)) is ln s + ln 4 − 2g for g well above 1.
  it("keeps a scaled chain's derivative where SECH(g)^2 alone is below the normal doubles", () => {
    const SCALE = 1e300;
    [355, 400].forEach((g) => {
      const found = derivativeAt(`TANH(${g} + 1E300*x)`, 1, 0);
      const expected = Math.exp(Math.log(4 * SCALE) - 2 * g);
      assert.ok(typeof found === "number" && Math.abs(found - expected) <= AGREEMENT * expected, `${g}: ${String(found)}`);
    });
  });

  // Main's text answers these; read left to right, a scale or divisor applied after SECH(g)^2, or a repeated slope
  // before TANH, would underflow or overflow first.
  it("applies SECH's square after every other factor and divisor, and TANH before a repeated slope", () => {
    const cases: readonly (readonly [string, number, string, number])[] = [
      ["TANH(x)*y", 1, "355,1E300,1", 1.790514490270052e-8],
      ["TANH(x)/y", 1, "355,1E-300,1", 1.7905144902700515e-8],
      ["TANH(x)*y*z", 1, "355,1,100", 1.7905144902700517e-306],
      ["y*TANH(x)*z", 1, "355,1,100", 1.7905144902700517e-306],
      ["TANH(x)/y/z", 1, "355,1,0.01", 1.7905144902700517e-306],
      ["TANH(1E-200+y*x)", 2, "0,1E200,1", -2e200],
    ];
    cases.forEach(([body, order, at, expected]) => {
      const text = String(formulaValue(`=DERIV.TEXT(LAMBDA(x, y, z, ${body}), "x", ${order})`));
      const found = formulaValue(`=LAMBDA(x, y, z, ${text})(${at})`);
      assert.ok(typeof found === "number" && Math.abs(found - expected) <= AGREEMENT * Math.abs(expected), `${body} at ${at}: ${String(found)}`);
    });
  });

  it("writes SECH's square once as a power where twice would pass the longest formula or cell text", () => {
    [
      [FORMULA_NESTING, MAX_FORMULA_LENGTH],
      [LONG_NESTING, MAX_TEXT_LENGTH],
    ].forEach(([levels = 0, limit = 0]) => {
      const nested = Array.from({ length: levels }).reduce<string>((inner) => `TANH(2*${inner})`, "x");
      const text = formulaValue(`=DERIV.TEXT(LAMBDA(x, ${nested}))`);
      assert.ok(typeof text === "string" && text.includes("^2") && text.length <= limit, `${levels}: ${String(text).length}`);
    });
  });

  // main's text cancels COSH(x+1)^2 against the 1/COSH(x+1)^2 it writes; SECH(x+1)^2 must cancel it too, or the
  // sixth derivative outgrows the node budget.
  it("cancels SECH against COSH, keeping a sixth derivative main answers", () => {
    const found = derivativeAt("TANH(x+1)*COSH(x+1)^2", 6, 0);
    const expected = 32 * Math.sinh(2);
    assert.ok(typeof found === "number" && Math.abs(found - expected) <= AGREEMENT * expected, String(found));
  });

  it("answers 0 past COSH's overflow, and sech² where it is finite", () => {
    [400, -400, 1e300].forEach((x) => assert.equal(derivativeAt("TANH(x)", 1, x), 0, String(x)));
    [0, 0.5, 20, -20].forEach((x) => {
      const found = derivativeAt("TANH(x)", 1, x);
      const expected = 1 / Math.cosh(x) ** 2;
      assert.ok(typeof found === "number" && Math.abs(found - expected) <= AGREEMENT * expected, `${x}: ${String(found)}`);
    });
  });

  it("writes the chain's own derivative first, so an outside factor meets it before SECH^2", () => {
    const text = String(formulaValue("=DERIV.TEXT(LAMBDA(x,y,1E-307*TANH(y*x)))"));
    assert.equal(text, "1e-307*y*SECH(y*x)*SECH(y*x)");
    assert.equal(formulaValue(`=LAMBDA(x,y,${text})(2E-307,1E307)`), 0.0706508248531645);
  });

  it("keeps 1/COSH(x)^2 where a parameter is spelled SECH, in any case, which would capture the call", () => {
    ["sech", "Sech", "SECH"].forEach((name) => {
      const text = String(formulaValue(`=DERIV.TEXT(LAMBDA(${name},TANH(${name})))`));
      assert.equal(text, `1/COSH(${name})^2`);
      assert.equal(formulaValue(`=LAMBDA(${name},${text})(1)`), 1 / Math.cosh(1) ** 2);
    });
  });

  it(`stays finite at every drawn x and order (DERIV_TANH_SEED=${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const x = (random() * 2 - 1) * X_SPREAD;
      const order = pick(random, ORDERS);
      const found = derivativeAt(pick(random, ["TANH(x)", "TANH(3*x)", "TANH(x)^2"]), order, x);
      assert.ok(typeof found === "number" && Number.isFinite(found), `x ${x}, order ${order}: ${String(found)}`);
    });
  });
});
