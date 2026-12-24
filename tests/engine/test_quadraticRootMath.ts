// rootReduction: ∫p/√q = R·√q + λ·∫dx/√q, checked exactly by p = R′·q + R·q′/2 + λ over generated p and q.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { rootReduction } from "../../src/engine/functions/quadratic-root-math.ts";
import {
  fraction,
  polyAdd,
  polyDerivative,
  polyMultiply,
  polySubtract,
  trim,
  type RationalPolynomial,
} from "../../src/engine/functions/rational-polynomial-math.ts";
import type { Fraction } from "../../src/engine/functions/rational-math.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const HALF = fraction(1n, 2n);
const COEFFICIENTS = [-3n, -2n, -1n, 0n, 1n, 2n, 5n];
const MAX_DEGREE = 9;

const randomPolynomial = (random: Random, degree: number): RationalPolynomial =>
  trim(Array.from({ length: degree + 1 }, () => fraction(pick(random, COEFFICIENTS), pick(random, [1n, 2n, 3n]))));

/** R′·q + R·q′/2 + λ, which must give back p. */
function differentiated(r: RationalPolynomial, lambda: Fraction, q: RationalPolynomial): RationalPolynomial {
  const halfSlope = polyMultiply(polyDerivative(q), [HALF]);
  return polyAdd(polyAdd(polyMultiply(polyDerivative(r), q), polyMultiply(r, halfSlope)), [lambda]);
}

describe("rootReduction", () => {
  it("gives R and λ with (R·√q)′ + λ/√q = p/√q, exactly", () => {
    forTrials(41, 200, (random) => {
      const q = [fraction(pick(random, COEFFICIENTS)), fraction(pick(random, COEFFICIENTS)), fraction(pick(random, [-2n, -1n, 1n, 3n]))];
      const p = randomPolynomial(random, Math.floor(random() * MAX_DEGREE));
      const reduction = rootReduction(p, q);
      assert.ok(reduction !== null);
      assert.deepEqual(trim(polySubtract(differentiated(reduction.r, reduction.lambda, q), p)), [], p.map((c) => `${c.numerator}/${c.denominator}`).join(" "));
    });
  });

  it("leaves a constant p as λ alone, and writes ∫x/√(x² + 1) as √q", () => {
    assert.deepEqual(rootReduction([fraction(3n)], [fraction(1n), fraction(0n), fraction(1n)]), { r: [], lambda: fraction(3n) });
    assert.deepEqual(rootReduction([fraction(0n), fraction(1n)], [fraction(1n), fraction(0n), fraction(1n)]), { r: [fraction(1n)], lambda: fraction(0n) });
  });

  it("declines a q that is not of degree 2", () => {
    assert.equal(rootReduction([fraction(1n)], [fraction(1n), fraction(1n)]), null);
    assert.equal(rootReduction([fraction(1n)], [fraction(1n), fraction(0n), fraction(0n)]), null);
    assert.equal(rootReduction([fraction(1n)], [fraction(1n), fraction(0n), fraction(1n), fraction(1n)]), null);
  });

  it("checks one product against hand algebra: ∫√(x² + 1) = (x/2)·√q + (1/2)·∫dx/√q", () => {
    const q = [fraction(1n), fraction(0n), fraction(1n)];
    assert.deepEqual(rootReduction(q, q), { r: [fraction(0n), HALF], lambda: HALF });
  });
});
