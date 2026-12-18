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

const derivativeAt = (body: string, order: number, x: number): unknown =>
  formulaValue(`=LAMBDA(x, ${String(formulaValue(`=DERIV.TEXT(LAMBDA(x, ${body}), , ${order})`))})(${x})`);

describe("DERIV.TEXT of TANH", () => {
  it("writes the first derivative as SECH(x)^2", () => {
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(x, TANH(x)))"), "SECH(x)^2");
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(x, TANH(2*x + 1)))"), "2*SECH(2*x + 1)^2");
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
    assert.equal(text, "1e-307*y*SECH(y*x)^2");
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
