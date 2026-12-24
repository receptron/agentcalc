// The reduction formulas behind INTEG.TEXT's rule for powers of TAN, COT, SEC, CSC and TANH (tangent-power-math.ts):
// for every name and power up to the cap, the reduced terms and base integral differentiate back to fⁿ(u) at fixed
// points away from the poles; and the edge inputs directly.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Fraction } from "../../src/engine/functions/rational-math.ts";
import { fraction, ONE } from "../../src/engine/functions/rational-polynomial-math.ts";
import { MAX_TANGENT_POWER } from "../../src/engine/functions/symbolic-integral-tangent.ts";
import { tangentPowerIntegral, type PoweredTangent } from "../../src/engine/functions/tangent-power-math.ts";

const NAMES: readonly PoweredTangent[] = ["TAN", "COT", "SEC", "CSC", "TANH"];
// Inside (0, π/2) and its negative, away from every pole of the five functions.
const POINTS = [0.3, 0.7, 1.1, -0.4, -1.2];
const STEP = 1e-5;
// A central difference of step 1e-5 is good to about 1e-9 of the function's size here.
const AGREEMENT = 1e-6;

const FUNCTIONS: Readonly<Record<PoweredTangent, (u: number) => number>> = {
  TAN: Math.tan,
  COT: (u) => 1 / Math.tan(u),
  SEC: (u) => 1 / Math.cos(u),
  CSC: (u) => 1 / Math.sin(u),
  TANH: Math.tanh,
};
const PARTNER: Readonly<Partial<Record<PoweredTangent, (u: number) => number>>> = { SEC: Math.tan, CSC: (u) => 1 / Math.tan(u) };
const FIRST_POWER: Readonly<Record<PoweredTangent, (u: number) => number>> = {
  TAN: (u) => -Math.log(Math.abs(Math.cos(u))),
  COT: (u) => Math.log(Math.abs(Math.sin(u))),
  SEC: (u) => Math.log(Math.abs(1 / Math.cos(u) + Math.tan(u))),
  CSC: (u) => Math.log(Math.abs(Math.tan(u / 2))),
  TANH: (u) => Math.log(Math.cosh(u)),
};

const valueOf = (q: Fraction): number => Number(q.numerator) / Number(q.denominator);

/** F(u) from the reduction: Σ c·fᵏ(·partner) plus the base integral. */
function antiderivativeAt(name: PoweredTangent, n: number, u: number): number {
  const integral = tangentPowerIntegral(name, n);
  assert.ok(integral !== null);
  const partner = PARTNER[name]?.(u) ?? 1;
  const terms = integral.terms.reduce((sum, term) => sum + valueOf(term.coefficient) * FUNCTIONS[name](u) ** term.power * partner, 0);
  const { rest } = integral;
  const base = rest === null ? 0 : valueOf(rest.coefficient) * (rest.order === 0 ? u : FIRST_POWER[name](u));
  return terms + base;
}

describe("tangentPowerIntegral", () => {
  it("differentiates back to fⁿ(u) for every name and power up to the cap", () => {
    NAMES.forEach((name) =>
      Array.from({ length: MAX_TANGENT_POWER }, (_, k) => k + 1).forEach((n) =>
        POINTS.forEach((u) => {
          const slope = (antiderivativeAt(name, n, u + STEP) - antiderivativeAt(name, n, u - STEP)) / (2 * STEP);
          const expected = FUNCTIONS[name](u) ** n;
          assert.ok(Math.abs(slope - expected) <= AGREEMENT * Math.max(1, Math.abs(expected)), `${name}^${n} at ${u}: ${slope} vs ${expected}`);
        }),
      ),
    );
  });

  it("reduces SEC⁴ to its two weighted terms with no base integral, and leaves TAN¹ as its base integral alone", () => {
    assert.deepEqual(tangentPowerIntegral("SEC", 4), {
      terms: [
        { power: 2, coefficient: fraction(1n, 3n) },
        { power: 0, coefficient: fraction(2n, 3n) },
      ],
      rest: null,
    });
    assert.deepEqual(tangentPowerIntegral("TAN", 1), { terms: [], rest: { order: 1, coefficient: ONE } });
  });

  it("declines a power below 1 or not whole", () => {
    [0, -1, 1.5, Number.NaN].forEach((n) => assert.equal(tangentPowerIntegral("TAN", n), null, String(n)));
  });
});
