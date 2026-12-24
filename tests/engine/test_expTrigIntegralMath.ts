// The polynomials behind INTEG.TEXT's rule for a polynomial times EXP and SIN or COS (exp-trig-integral-math.ts),
// checked by the derivative identity that defines them over generated exact polynomials and slopes, and the edge
// inputs directly. Rerun with EXP_TRIG_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expTrigPolynomials, hyperbolicTrigPolynomials, type HyperbolicName, type TrigName } from "../../src/engine/functions/exp-trig-integral-math.ts";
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
const HYPERBOLICS: readonly HyperbolicName[] = ["SINH", "COSH"];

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

/** The SIN and COS factors of S·SIN(v) + C·COS(v) differentiated, for the slope c of v. */
const waveDerivative = (c: Fraction, sine: RationalPolynomial, cosine: RationalPolynomial): [RationalPolynomial, RationalPolynomial] => [
  polySubtract(polyDerivative(sine), polyScale(cosine, c)),
  polyAdd(polyDerivative(cosine), polyScale(sine, c)),
];

describe(`hyperbolicTrigPolynomials (seed ${SEED}; rerun with EXP_TRIG_SEED=${SEED})`, () => {
  it("differentiates back to p·SINH(u)·trig(v) or p·COSH(u)·trig(v) for every pair of slopes but (0, 0)", () => {
    forTrials(SEED + 1, TRIALS, (random) => {
      const [a, c, p] = [someFraction(random), someFraction(random), somePolynomial(random)];
      const [trig, hyperbolic] = [pick(random, TRIGS), pick(random, HYPERBOLICS)];
      const parts = hyperbolicTrigPolynomials(p, a, c, trig, hyperbolic);
      if (a.numerator === 0n && c.numerator === 0n) {
        assert.equal(parts, null);
        return;
      }
      assert.ok(parts !== null, `seed ${SEED}`);
      // (COSH(u)·A + SINH(u)·B)′ = COSH(u)·(A′ + a·B) + SINH(u)·(B′ + a·A).
      const [coshA, coshB] = waveDerivative(c, parts.cosh.sine, parts.cosh.cosine);
      const [sinhA, sinhB] = waveDerivative(c, parts.sinh.sine, parts.sinh.cosine);
      const coshPart = [polyAdd(coshA, polyScale(parts.sinh.sine, a)), polyAdd(coshB, polyScale(parts.sinh.cosine, a))];
      const sinhPart = [polyAdd(sinhA, polyScale(parts.cosh.sine, a)), polyAdd(sinhB, polyScale(parts.cosh.cosine, a))];
      const [onCosh, onSinh] = hyperbolic === "COSH" ? [targets(p, trig), [[], []]] : [[[], []], targets(p, trig)];
      assert.deepEqual(coshPart, onCosh, `seed ${SEED}`);
      assert.deepEqual(sinhPart, onSinh, `seed ${SEED}`);
    });
  });

  it("declines slopes that are both 0 and gives the closed forms for p = 1", () => {
    assert.equal(hyperbolicTrigPolynomials([ONE], ZERO, ZERO, "SIN", "SINH"), null);
    const half = fraction(1n, 2n);
    assert.deepEqual(hyperbolicTrigPolynomials([ONE], ONE, ONE, "SIN", "SINH"), {
      norm: fraction(2n),
      cosh: { sine: [half], cosine: [] },
      sinh: { sine: [], cosine: [fraction(-1n, 2n)] },
    });
    // A constant SINH or COSH (slope 0) leaves only the part of the constant it is.
    assert.deepEqual(hyperbolicTrigPolynomials([ONE], ZERO, ONE, "COS", "COSH"), {
      norm: ONE,
      cosh: { sine: [ONE], cosine: [] },
      sinh: { sine: [], cosine: [] },
    });
  });
});
