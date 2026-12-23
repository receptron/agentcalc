// The gcd of rational polynomials settled first modulo a prime: the same monic gcd as the exact remainders, and a
// proof of coprimality only where the prime can give one.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fraction, polyGcd, polyMultiply, type RationalPolynomial } from "../../src/engine/functions/rational-polynomial-math.ts";
import { boundedGcd, commonFactor, provedCoprime, remainderBudget } from "../../src/engine/functions/rational-coprime-math.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const PRIME = 67108859n;
const TRIALS = 400;
const MAX_FACTOR_DEGREE = 4;
const COEFFICIENTS = [-3n, -2n, -1n, 0n, 1n, 2n, 5n, PRIME, 2n * PRIME];
const DENOMINATORS = [1n, 1n, 2n, 3n, PRIME];
const SMALL_COEFFICIENTS = [-3n, -2n, -1n, 0n, 1n, 2n, 5n];
const SMALL_DENOMINATORS = [1n, 1n, 2n, 3n];
const HALF = 0.5;
const [DENSE_TOP_DEGREE, DENSE_BOTTOM_DEGREE, DENSE_SCALE] = [60, 30, 1e13];

const poly = (...coefficients: bigint[]): RationalPolynomial => coefficients.map((c) => fraction(c));

function randomPolynomial(random: Random, numerators: readonly bigint[]): RationalPolynomial {
  const degree = Math.floor(random() * (MAX_FACTOR_DEGREE + 1));
  const denominators = numerators === SMALL_COEFFICIENTS ? SMALL_DENOMINATORS : DENOMINATORS;
  const drawn = Array.from({ length: degree + 1 }, () => fraction(pick(random, numerators), pick(random, denominators)));
  const last = drawn.length - 1;
  return drawn.map((c, k) => (k === last && c.numerator === 0n ? fraction(1n) : c));
}

describe("rational-coprime-math", () => {
  it("answers polyGcd's gcd on generated products, or null only where a coefficient is as large as the prime", () => {
    forTrials(Number(process.env["SEED"] ?? 1), TRIALS, (random) => {
      const coefficients = random() < HALF ? SMALL_COEFFICIENTS : COEFFICIENTS;
      const draw = (): RationalPolynomial => randomPolynomial(random, coefficients);
      const shared = draw();
      const [a, b] = [polyMultiply(shared, draw()), polyMultiply(draw(), draw())];
      [
        [a, b],
        [polyMultiply(a, shared), b],
        [a, polyMultiply(b, shared)],
      ].forEach(([left, right]) => {
        const answer = commonFactor(left, right, remainderBudget());
        if (answer !== null || coefficients === SMALL_COEFFICIENTS) assert.deepEqual(answer, polyGcd(left, right));
      });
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

  it("answers null once a remainder passes the bound, as for x times two dense polynomials", () => {
    const dense = (degree: number, phase: number): RationalPolynomial => [
      fraction(0n),
      ...Array.from({ length: degree }, (_, k) => fraction(BigInt(Math.floor(DENSE_SCALE * (1.2 + Math.sin(k + phase)))))),
    ];
    assert.equal(boundedGcd(dense(DENSE_TOP_DEGREE, 0), dense(DENSE_BOTTOM_DEGREE, 1), remainderBudget()), null);
    assert.equal(commonFactor(dense(DENSE_TOP_DEGREE, 0), dense(DENSE_BOTTOM_DEGREE, 1), remainderBudget()), null);
    assert.deepEqual(commonFactor(dense(DENSE_TOP_DEGREE, 0), poly(1n, 1n), remainderBudget()), poly(1n));
    // Coprime past the bound: only the prime settles it.
    const [top, bottom] = [
      [fraction(1n), ...dense(DENSE_TOP_DEGREE, 0).slice(1)],
      [fraction(1n), ...dense(DENSE_BOTTOM_DEGREE, 1).slice(1)],
    ];
    assert.equal(boundedGcd(top, bottom, remainderBudget()), null);
    assert.deepEqual(commonFactor(top, bottom, remainderBudget()), poly(1n));
  });

  it("does not prove coprimality where the prime divides a denominator or a leading coefficient", () => {
    assert.equal(provedCoprime([fraction(1n, PRIME), fraction(1n)], poly(1n, 1n)), false);
    assert.equal(provedCoprime(poly(1n, PRIME), poly(0n, 1n)), false);
    assert.deepEqual(commonFactor(poly(1n, PRIME), poly(0n, 1n), remainderBudget()), poly(1n));
    assert.deepEqual(commonFactor(poly(PRIME, PRIME), poly(1n, 1n), remainderBudget()), poly(1n, 1n));
  });
});

describe("rational-coprime-math remainder budget", () => {
  it("shares one budget across every gcd of a call, and answers null once it is spent", () => {
    const budget = remainderBudget();
    const [a, b] = [poly(-1n, 0n, 1n), poly(1n, 1n)];
    assert.deepEqual(boundedGcd(a, b, budget), poly(1n, 1n));
    const spent = remainderBudget().work - budget.work;
    assert.ok(spent > 0);
    budget.work = spent - 1;
    assert.equal(boundedGcd(a, b, budget), null);
    budget.work = spent;
    assert.deepEqual(boundedGcd(a, b, budget), poly(1n, 1n));
    assert.equal(budget.work, 0);
    assert.equal(commonFactor(a, b, budget), null);
    assert.deepEqual(commonFactor(poly(0n, 1n), b, budget), poly(1n));
  });

  it("charges each shift the bits of its factor and of the coefficients it rewrites", () => {
    // (x + 1)(x + 256) by x + 1: factor 1 leaves 256 and 0 (1 + 9 + 1), then factor 256 leaves 0 and 0 (9 + 1 + 1).
    const [dividend, divisor] = [poly(256n, 257n, 1n), poly(1n, 1n)];
    const CHARGE = 22;
    assert.equal(boundedGcd(dividend, divisor, { work: CHARGE - 1 }), null);
    const budget = { work: CHARGE };
    assert.deepEqual(boundedGcd(dividend, divisor, budget), divisor);
    assert.equal(budget.work, 0);
  });

  it("stops a check at the coefficient bound, so one dense check leaves the budget to the next", () => {
    const budget = remainderBudget();
    const dense = (degree: number, phase: number): RationalPolynomial => [
      fraction(0n),
      ...Array.from({ length: degree }, (_, k) => fraction(BigInt(Math.floor(DENSE_SCALE * (1.2 + Math.sin(k + phase)))))),
    ];
    assert.equal(boundedGcd(dense(DENSE_TOP_DEGREE, 0), dense(DENSE_BOTTOM_DEGREE, 1), budget), null);
    assert.deepEqual(boundedGcd(poly(-1n, 0n, 1n), poly(1n, 1n), budget), poly(1n, 1n));
  });
});
