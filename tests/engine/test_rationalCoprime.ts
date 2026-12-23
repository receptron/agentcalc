// The gcd of rational polynomials settled first modulo a prime: the same monic gcd as the exact remainders, and a
// proof of coprimality only where the prime can give one.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fraction, polyGcd, polyMultiply, type RationalPolynomial } from "../../src/engine/functions/rational-polynomial-math.ts";
import { commonFactor, provedCoprime } from "../../src/engine/functions/rational-coprime-math.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const PRIME = 67108859n;
const TRIALS = 400;
const MAX_FACTOR_DEGREE = 4;
const COEFFICIENTS = [-3n, -2n, -1n, 0n, 1n, 2n, 5n, PRIME, 2n * PRIME];
const DENOMINATORS = [1n, 1n, 2n, 3n, PRIME];

const poly = (...coefficients: bigint[]): RationalPolynomial => coefficients.map((c) => fraction(c));

function randomPolynomial(random: Random): RationalPolynomial {
  const degree = Math.floor(random() * (MAX_FACTOR_DEGREE + 1));
  const coefficients = Array.from({ length: degree + 1 }, () => fraction(pick(random, COEFFICIENTS), pick(random, DENOMINATORS)));
  const last = coefficients.length - 1;
  return coefficients.map((c, k) => (k === last && c.numerator === 0n ? fraction(1n) : c));
}

describe("rational-coprime-math", () => {
  it("answers polyGcd's gcd on generated products with and without a shared factor", () => {
    forTrials(Number(process.env.SEED ?? 1), TRIALS, (random) => {
      const shared = randomPolynomial(random);
      const [a, b] = [polyMultiply(shared, randomPolynomial(random)), polyMultiply(randomPolynomial(random), randomPolynomial(random))];
      [
        [a, b],
        [polyMultiply(a, shared), b],
        [a, polyMultiply(b, shared)],
      ].forEach(([left, right]) => assert.deepEqual(commonFactor(left, right), polyGcd(left, right)));
    });
  });

  it("proves coprimality only where the two are coprime and the prime keeps both", () => {
    assert.equal(provedCoprime(poly(0n, 1n), poly(1n, 1n)), true);
    assert.equal(provedCoprime(poly(1n), poly(0n, 0n, 1n)), true);
    assert.equal(provedCoprime(poly(0n, 1n), poly(0n, 2n)), false);
    assert.equal(provedCoprime(poly(-1n, 0n, 1n), poly(1n, 1n)), false);
    assert.equal(provedCoprime([], poly(1n)), true);
    assert.equal(provedCoprime([], poly(0n, 1n)), false);
    assert.equal(provedCoprime([], []), false);
  });

  it("does not prove coprimality where the prime divides a denominator or a leading coefficient", () => {
    assert.equal(provedCoprime([fraction(1n, PRIME), fraction(1n)], poly(1n, 1n)), false);
    assert.equal(provedCoprime(poly(1n, PRIME), poly(0n, 1n)), false);
    assert.deepEqual(commonFactor(poly(1n, PRIME), poly(0n, 1n)), poly(1n));
    assert.deepEqual(commonFactor(poly(PRIME, PRIME), poly(1n, 1n)), poly(1n, 1n));
  });
});
