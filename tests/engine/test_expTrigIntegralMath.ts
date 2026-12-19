// The polynomials behind INTEG.TEXT's rule for a polynomial times EXP and SIN or COS (exp-trig-integral-math.ts),
// checked by the derivative identity that defines them over generated exact polynomials and slopes, and the edge
// inputs directly. Rerun with EXP_TRIG_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expTrigPolynomials, type TrigName } from "../../src/engine/functions/exp-trig-integral-math.ts";
import type { Fraction } from "../../src/engine/functions/rational-math.ts";
import {
  fraction,
  ONE,
  polyAdd,
  polyDerivative,
  polyScale,
  polySubtract,
  trim,
  ZERO,
  type RationalPolynomial,
} from "../../src/engine/functions/rational-polynomial-math.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["EXP_TRIG_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
const LARGEST_DEGREE = 6;
const SMALL = [-7, -3, -2, -1, 0, 1, 2, 5, 11];
const DENOMINATORS = [1, 2, 3, 7, 10];
const TRIGS: readonly TrigName[] = ["SIN", "COS"];

const someFraction = (random: Random): Fraction => fraction(BigInt(pick(random, SMALL)), BigInt(pick(random, DENOMINATORS)));
const somePolynomial = (random: Random): RationalPolynomial =>
  trim(Array.from({ length: 1 + Math.floor(random() * (LARGEST_DEGREE + 1)) }, () => someFraction(random)));

/** (e^u·(S·sin v + C·cos v))′ / e^u, as its sin and cos factors, for slopes a of u and c of v. */
const derivativeFactors = (a: Fraction, c: Fraction, sine: RationalPolynomial, cosine: RationalPolynomial): [RationalPolynomial, RationalPolynomial] => [
  polySubtract(polyAdd(polyScale(sine, a), polyDerivative(sine)), polyScale(cosine, c)),
  polyAdd(polyAdd(polyScale(cosine, a), polyDerivative(cosine)), polyScale(sine, c)),
];

const targets = (p: RationalPolynomial, trig: TrigName): [RationalPolynomial, RationalPolynomial] => (trig === "SIN" ? [p, []] : [[], p]);

describe(`expTrigPolynomials (seed ${SEED}; rerun with EXP_TRIG_SEED=${SEED})`, () => {
  it("differentiates back to p·EXP(u)·SIN(v) or p·EXP(u)·COS(v) for every pair of slopes but (0, 0)", () => {
    forTrials(SEED, TRIALS, (random) => {
      const [a, c, p] = [someFraction(random), someFraction(random), somePolynomial(random)];
      const trig = pick(random, TRIGS);
      const parts = expTrigPolynomials(p, a, c, trig);
      if (a.numerator === 0n && c.numerator === 0n) {
        assert.equal(parts, null);
        return;
      }
      assert.ok(parts !== null, `seed ${SEED}`);
      assert.deepEqual(derivativeFactors(a, c, parts.sine, parts.cosine), targets(p, trig), `seed ${SEED}`);
    });
  });

  it("declines slopes that are both 0, gives 0 for p = 0, and the closed form for p = 1", () => {
    assert.equal(expTrigPolynomials([ONE], ZERO, ZERO, "SIN"), null);
    assert.equal(expTrigPolynomials([ONE], ZERO, ZERO, "COS"), null);
    assert.deepEqual(expTrigPolynomials([], ONE, ONE, "SIN"), { norm: fraction(2n), sine: [], cosine: [] });
    assert.deepEqual(expTrigPolynomials([ONE], ONE, ONE, "SIN"), { norm: fraction(2n), sine: [fraction(1n, 2n)], cosine: [fraction(-1n, 2n)] });
    assert.deepEqual(expTrigPolynomials([ONE], ZERO, fraction(2n), "SIN"), { norm: fraction(4n), sine: [], cosine: [fraction(-1n, 2n)] });
    assert.deepEqual(expTrigPolynomials([ONE], fraction(-1n), ZERO, "COS"), { norm: ONE, sine: [], cosine: [fraction(-1n)] });
  });
});
