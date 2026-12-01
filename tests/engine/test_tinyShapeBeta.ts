// The incomplete beta when the second shape is tiny and the answer small (#360): expanded in that shape
// instead of found as 1 − (something near 1). Reference values are mpmath's at 50 digits.
// The generated check compares a = 1 and a = 2 with their closed forms; rerun with TINY_BETA_SEED=<seed>.
// Its tolerance is the worst case, where the expansion hands over to the usual evaluation.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { digamma, tinyShapeTail, trigamma } from "../../src/engine/functions/tinyShapeBeta.ts";
import { regularizedBetaFromLogs } from "../../src/engine/functions/special-functions.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const closeTo = (actual: number, expected: number, tolerance: number, label: string): void =>
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.abs(expected), `${label}: ${actual} vs ${expected}`);

/** I_x(a, b), given x as its distance y from 1. */
const betaBelow = (y: number, a: number, b: number): number => regularizedBetaFromLogs(Math.log1p(-y), Math.log(y), a, b);

describe("digamma and trigamma", () => {
  it("match mpmath", () => {
    const expected: [number, number, number][] = [
      [0.5, -1.9635100260214235, 4.9348022005446793],
      [1, -0.57721566490153286, 1.6449340668482264],
      [2.5, 0.70315664064524319, 0.49035775610023486],
      [10, 2.2517525890667211, 0.10516633568168575],
      [123.4, 4.8113737751162774, 0.0081366516108652633],
    ];
    expected.forEach(([x, psi, psiPrime]) => {
      closeTo(digamma(x), psi, 1e-14, `digamma(${x})`);
      closeTo(trigamma(x), psiPrime, 1e-14, `trigamma(${x})`);
    });
  });
});

describe("BETA.DIST with a tiny second shape", () => {
  it("keeps the small answer's digits", () => {
    closeTo(Number(formulaValue("=BETA.DIST(0.99,2,1E-10,TRUE)")), 3.6151701853836228e-10, 1e-13, "b = 1e-10");
    closeTo(Number(formulaValue("=BETA.DIST(0.9,1,1E-12,TRUE)")), 2.3025850929913949e-12, 1e-13, "b = 1e-12");
    closeTo(Number(formulaValue("=BETA.DIST(0.9999999999999999,1,1E-300,TRUE)")), 3.6736800569677102e-299, 1e-13, "b = 1e-300");
  });

  it("for other first shapes", () => {
    closeTo(betaBelow(0.001, 0.5, 1e-9), 8.2935494164618781e-9, 1e-12, "a = 0.5");
    closeTo(betaBelow(0.05, 7, 3e-8), 2.4833776390255296e-8, 1e-12, "a = 7");
    closeTo(betaBelow(0.00001, 30000, 1e-15), 9.0568529461308443e-16, 1e-12, "a = 30000");
  });

  it("leaves a shape that is not tiny, or an x outside the tail, to the usual evaluation", () => {
    assert.equal(tinyShapeTail(0.1, Math.log(0.1), 2, 0.5), null);
    assert.equal(tinyShapeTail(0.6, Math.log(0.6), 1, 1e-12), null);
    assert.equal(tinyShapeTail(0.1, Math.log(0.1), 20, 1e-12), null);
  });
});

const HANDOVER_TOLERANCE = 1e-9;
const baseSeed = Number(process.env.TINY_BETA_SEED ?? Date.now() % 1_000_000);

describe(`closed forms for a = 1 and a = 2 (seed ${baseSeed})`, () => {
  it("I_x(1, b) = 1 − y^b and I_x(2, b) = 1 − y^b (1 + b(1 − y))", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 500 }).forEach(() => {
      const b = 10 ** (-300 + 296 * random());
      const a = random() < 0.5 ? 1 : 2;
      const y = (1 / (a + 2)) * 10 ** (-15 * random());
      const exact = a === 1 ? -Math.expm1(b * Math.log(y)) : -Math.expm1(b * Math.log(y) + Math.log1p(b * (1 - y)));
      closeTo(betaBelow(y, a, b), exact, HANDOVER_TOLERANCE, `seed ${baseSeed}: a ${a}, b ${b}, y ${y}`);
    });
  });
});

describe("the small-x side", () => {
  it("needs no expansion: nothing cancels there", () => {
    closeTo(Number(formulaValue("=BETA.DIST(0.3,2,1E-12,TRUE)")), 5.6674943938775767e-14, 1e-13, "x = 0.3");
    closeTo(Number(formulaValue("=BETA.DIST(0.01,0.5,1E-200,TRUE)")), 2.0067069546215116e-201, 1e-13, "b = 1e-200");
  });
});
