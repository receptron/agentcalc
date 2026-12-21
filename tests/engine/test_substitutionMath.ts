// The condition behind INTEG.TEXT's substitution rule (substitution-math.ts): r = k·g′ gives k, over seeded generated
// g and k, and any r that is not such a multiple, or a g of degree below 2, gives null. Rerun with SUBSTITUTION_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Fraction } from "../../src/engine/functions/rational-math.ts";
import { fraction, multiply, polyAdd, polyDerivative, polyScale, ZERO, type RationalPolynomial } from "../../src/engine/functions/rational-polynomial-math.ts";
import { isSubstitutedInner, substitutionScale } from "../../src/engine/functions/substitution-math.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["SUBSTITUTION_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
const NUMERATORS = [-7, -3, -2, -1, 1, 2, 3, 5];
const COEFFICIENTS = [-4, -1, 0, 1, 2, 6];
const DENOMINATORS = [1, 2, 3, 7];
const DEGREES = [2, 3, 4, 6];

const someFraction = (random: Random, numerators: number[]): Fraction => fraction(BigInt(pick(random, numerators)), BigInt(pick(random, DENOMINATORS)));
const nonzero = (random: Random): Fraction => someFraction(random, NUMERATORS);

/** A polynomial of the given degree, its leading coefficient nonzero. */
const polynomialOf = (random: Random, degree: number): Fraction[] => [
  ...Array.from({ length: degree }, () => someFraction(random, COEFFICIENTS)),
  nonzero(random),
];

const sameFraction = (a: Fraction, b: Fraction): boolean => a.numerator === b.numerator && a.denominator === b.denominator;

/** Whether a nonzero r is proportional to s: rᵢ·sⱼ = rⱼ·sᵢ for every i and j, over the same length. */
const isMultiple = (r: RationalPolynomial, s: RationalPolynomial): boolean =>
  r.length > 0 && r.length === s.length && r.every((ri, i) => s.every((sj, j) => sameFraction(multiply(ri, sj), multiply(r[j] ?? ZERO, s[i] ?? ZERO))));

const monomial = (degree: number, c: Fraction): Fraction[] => [...Array.from({ length: degree }, () => ZERO), c];

describe(`substitutionScale (seed ${SEED}; rerun with SUBSTITUTION_SEED=${SEED})`, () => {
  it("gives k for r = k·g′, g of degree 2 or more, trailing zeros or not", () => {
    forTrials(SEED, TRIALS, (random) => {
      const g = polynomialOf(random, pick(random, DEGREES));
      const k = nonzero(random);
      const r = polyScale(polyDerivative(g), k);
      assert.deepEqual(substitutionScale(r, g), k, `seed ${SEED}`);
      assert.deepEqual(substitutionScale([...r, ZERO], [...g, ZERO, ZERO]), k, `seed ${SEED}`);
    });
  });

  it("gives k exactly when r is a nonzero multiple of g′, judged by cross products, after a term is added to one", () => {
    forTrials(SEED + 1, TRIALS, (random) => {
      const g = polynomialOf(random, pick(random, DEGREES));
      const r = polyScale(polyDerivative(g), nonzero(random));
      const at = Math.floor(random() * (r.length + 1));
      const changed = polyAdd(r, monomial(at, nonzero(random)));
      const k = substitutionScale(changed, g);
      assert.equal(k !== null, isMultiple(changed, polyDerivative(g)), `seed ${SEED}: a term of degree ${at} added`);
      if (k !== null) assert.deepEqual(polyScale(polyDerivative(g), k), changed, `seed ${SEED}`);
      assert.equal(substitutionScale(polyScale(r, fraction(0n)), g), null, `seed ${SEED}: r = 0`);
    });
  });

  it("gives null for a g of degree below 2, the core table's linear u and constants", () => {
    const [two, three] = [fraction(2n), fraction(3n)];
    [[], [ZERO], [three], [three, two], [three, two, ZERO]].forEach((g: RationalPolynomial) => {
      assert.equal(isSubstitutedInner(g), false, String(g.length));
      [[], [two], [two, three]].forEach((r: RationalPolynomial) => assert.equal(substitutionScale(r, g), null));
    });
    assert.equal(isSubstitutedInner([three, two, fraction(1n)]), true);
  });

  it("takes an empty r or one of a lower degree as no multiple", () => {
    const g = [fraction(1n), ZERO, fraction(1n)];
    assert.deepEqual(substitutionScale([ZERO, fraction(4n)], g), fraction(2n));
    assert.equal(substitutionScale([], g), null);
    assert.equal(substitutionScale([fraction(4n)], g), null);
    assert.equal(substitutionScale([ZERO, ZERO, fraction(4n)], g), null);
  });
});
