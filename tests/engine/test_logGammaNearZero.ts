// ln Γ(x) close to 0 (#340): the Lanczos sum lost digits there and overflowed below about 1e-17.
// References: Python's math.lgamma, `python3 -c "import math; print(math.lgamma(1e-10))"`.
// Rerun the generated check with LOG_GAMMA_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { logBeta, logGamma } from "../../src/engine/functions/special-functions.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const RELATIVE = 1e-15;
// The Lanczos sum itself is good to a few units of 1e-15, which bounds the cross-check of its two paths.
const LANCZOS_RELATIVE = 1e-14;
const assertClose = (actual: number, expected: number, label: string, relative = RELATIVE): void =>
  assert.ok(Math.abs(actual - expected) <= relative * Math.max(1, Math.abs(expected)), `${label}: ${actual} vs ${expected}`);

describe("ln Γ below ½", () => {
  it("matches the reference down to the smallest doubles", () => {
    const references: [number, number][] = [
      [1e-300, 690.7755278982137],
      [1e-100, 230.25850929940458],
      [1e-20, 46.051701859880914],
      [1e-17, 39.14394658089878],
      [1e-12, 27.631021115927975],
      [1e-10, 23.025850929882736],
      [1e-6, 13.81550998074943],
      [0.001, 6.907178885383854],
      [0.1, 2.2527126517342055],
      [0.3, 1.0957979948180754],
      [0.4999, 0.5725613186041184],
    ];
    references.forEach(([x, expected]) => assertClose(logGamma(x), expected, `ln Γ(${x})`));
  });

  it("reaches GAMMALN, GAMMALN.PRECISE and the distributions with a small shape", () => {
    assertClose(Number(formulaValue("=GAMMALN(1E-10)")), 23.025850929882736, "GAMMALN(1E-10)");
    assertClose(Number(formulaValue("=GAMMALN.PRECISE(1E-300)")), 690.7755278982137, "GAMMALN.PRECISE(1E-300)");
    assert.equal(formulaValue("=GAMMALN(0)"), "#NUM!");
    // P(k, 1) = 1 − k E₁(1) + O(k²) for a tiny shape k; E₁(1) = 0.21938393439552029.
    assertClose(Number(formulaValue("=GAMMA.DIST(1,1E-12,1,TRUE)")), 1 - 1e-12 * 0.21938393439552029, "GAMMA.DIST with shape 1e-12");
  });
});

describe("the beta and gamma functions with a shape below ½", () => {
  it("B(a, 1) = 1 / a, and the closed forms of BETA.DIST", () => {
    [1e-300, 1e-10, 0.1, 0.4].forEach((a) => assertClose(logBeta(a, 1), -Math.log(a), `ln B(${a}, 1)`));
    // I_x(a, 1) = xᵃ.
    assertClose(Number(formulaValue("=BETA.DIST(0.5,0.1,1,TRUE)")), 0.5 ** 0.1, "BETA.DIST(0.5,0.1,1)");
  });

  it("BETA.INV and GAMMA.INV invert their distributions", () => {
    const INVERSE = 1e-12;
    assertClose(Number(formulaValue(`=BETA.INV(${0.5 ** 0.1},0.1,1)`)), 0.5, "BETA.INV", INVERSE);
    assertClose(Number(formulaValue("=GAMMA.INV(GAMMA.DIST(2,0.2,1,TRUE),0.2,1)")), 2, "GAMMA.INV", INVERSE);
  });
});

const baseSeed = Number(process.env["LOG_GAMMA_SEED"] ?? Date.now() % 1_000_000);

describe(`generated (seed ${baseSeed})`, () => {
  const random = seededRandom(baseSeed);

  it("ln Γ(x) = ln Γ(x + 1) − ln x across the switch at ½", () => {
    Array.from({ length: 500 }, () => random()).forEach((x) => {
      assertClose(logGamma(x), logGamma(x + 1) - Math.log(x), `seed ${baseSeed}: x=${x}`, LANCZOS_RELATIVE);
    });
  });

  it("BETA.DIST with tiny shapes stays a probability", () => {
    Array.from({ length: 200 }, () => [random(), 10 ** (-12 * random()), 10 ** (-12 * random())]).forEach(([x, a, b]) => {
      const value = Number(formulaValue(`=BETA.DIST(${x},${a},${b},TRUE)`));
      assert.ok(value >= 0 && value <= 1, `seed ${baseSeed}: BETA.DIST(${x},${a},${b},TRUE) = ${value}`);
    });
  });
});
