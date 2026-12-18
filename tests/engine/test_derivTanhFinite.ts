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
// Nested this deep, SECH written twice passes the longest cell text and the power does not.
const LONG_NESTING = 70;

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

  // Main's text answers these; read left to right, a scale after SECH(g)^2, a divisor, or a repeated slope before TANH
  // would underflow or overflow first.
  it("keeps a scale written after TANH, a divisor, and a repeated slope at order 2", () => {
    const cases: readonly (readonly [string, number, string, number])[] = [
      ["TANH(x)*y", 1, "355,1E300", 1.790514490270052e-8],
      ["TANH(x)/y", 1, "355,1E-300", 1.7905144902700515e-8],
      ["TANH(1E-200+y*x)", 2, "0,1E200", -2e200],
    ];
    cases.forEach(([body, order, at, expected]) => {
      const text = String(formulaValue(`=DERIV.TEXT(LAMBDA(x, y, ${body}), "x", ${order})`));
      const found = formulaValue(`=LAMBDA(x, y, ${text})(${at})`);
      assert.ok(typeof found === "number" && Math.abs(found - expected) <= AGREEMENT * Math.abs(expected), `${body} at ${at}: ${String(found)}`);
    });
  });

  it("writes SECH's square once as a power where twice would pass the longest cell text", () => {
    const nested = Array.from({ length: LONG_NESTING }).reduce<string>((inner) => `TANH(2*${inner})`, "x");
    const text = formulaValue(`=DERIV.TEXT(LAMBDA(x, ${nested}))`);
    assert.ok(typeof text === "string" && text.includes("^2"), String(text).slice(0, 80));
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
