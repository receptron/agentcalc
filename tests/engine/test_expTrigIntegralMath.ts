// The coefficients behind INTEG.TEXT's EXP-times-SIN-or-COS rule (exp-trig-integral-math.ts), checked by the
// derivative identity that defines them over generated exact slopes, and the edge inputs directly.
// Rerun with EXP_TRIG_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expTrigCoefficients, type TrigName } from "../../src/engine/functions/exp-trig-integral-math.ts";
import type { Fraction } from "../../src/engine/functions/rational-math.ts";
import { add, fraction, multiply, ONE, subtract, ZERO } from "../../src/engine/functions/rational-polynomial-math.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["EXP_TRIG_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
const SMALL = [-7, -3, -2, -1, 0, 1, 2, 5, 11];
const DENOMINATORS = [1, 2, 3, 7, 10];

const someFraction = (random: Random): Fraction => fraction(BigInt(pick(random, SMALL)), BigInt(pick(random, DENOMINATORS)));

/** (e^u·(s·sin v + k·cos v))′ / e^u, as its sin and cos factors, for slopes a of u and c of v. */
const derivativeFactors = (a: Fraction, c: Fraction, sine: Fraction, cosine: Fraction): [Fraction, Fraction] => [
  subtract(multiply(a, sine), multiply(c, cosine)),
  add(multiply(c, sine), multiply(a, cosine)),
];

const TRIGS: readonly TrigName[] = ["SIN", "COS"];
const TARGETS: Record<TrigName, [Fraction, Fraction]> = { SIN: [ONE, ZERO], COS: [ZERO, ONE] };

describe(`expTrigCoefficients (seed ${SEED}; rerun with EXP_TRIG_SEED=${SEED})`, () => {
  it("differentiates back to EXP(u)·SIN(v) or EXP(u)·COS(v) for every pair of slopes but (0, 0)", () => {
    forTrials(SEED, TRIALS, (random) => {
      const [a, c] = [someFraction(random), someFraction(random)];
      const trig = pick(random, TRIGS);
      const parts = expTrigCoefficients(a, c, trig);
      if (a.numerator === 0n && c.numerator === 0n) {
        assert.equal(parts, null);
        return;
      }
      assert.ok(parts !== null, `seed ${SEED}: ${String(a.numerator)}/${String(a.denominator)}, ${String(c.numerator)}/${String(c.denominator)}`);
      assert.deepEqual(derivativeFactors(a, c, parts.sine, parts.cosine), TARGETS[trig]);
      assert.deepEqual(parts.norm, add(multiply(a, a), multiply(c, c)));
    });
  });

  it("declines slopes that are both 0, and works with either slope 0 alone", () => {
    assert.equal(expTrigCoefficients(ZERO, ZERO, "SIN"), null);
    assert.equal(expTrigCoefficients(ZERO, ZERO, "COS"), null);
    assert.deepEqual(expTrigCoefficients(ZERO, fraction(2n), "SIN"), { norm: fraction(4n), sine: ZERO, cosine: fraction(-1n, 2n) });
    assert.deepEqual(expTrigCoefficients(fraction(-1n), ZERO, "COS"), { norm: ONE, sine: ZERO, cosine: fraction(-1n) });
    assert.deepEqual(expTrigCoefficients(ONE, ONE, "SIN"), { norm: fraction(2n), sine: fraction(1n, 2n), cosine: fraction(-1n, 2n) });
  });
});
