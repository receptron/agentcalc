// The LN and ATAN factors behind INTEG.TEXT's rule for p/(a·xⁿ + b) (binomial-fraction-math.ts): the derivative of the
// assembled antiderivative, evaluated in doubles, is p/(a·xⁿ + b) at generated points for generated exact p, a, b and n,
// and the edge inputs directly. Rerun with BINOMIAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { binomialIntegral, type BinomialIntegral, type RadicalTerm } from "../../src/engine/functions/binomial-fraction-math.ts";
import type { Fraction } from "../../src/engine/functions/rational-math.ts";
import { fraction, ONE, trim, type RationalPolynomial } from "../../src/engine/functions/rational-polynomial-math.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["BINOMIAL_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
const DEGREES = [3, 4, 5, 6, 7, 8, 12, 30];
const SMALL = [-7, -3, -2, -1, 1, 2, 5, 11];
const DENOMINATORS = [1, 2, 3, 10];
// The derivative is a sum of a few dozen terms each near the answer's size, so it keeps about this many digits.
const AGREEMENT = 1e-9;
// A point this close to a real root is skipped, as the quotient there has no digits to compare.
const ROOT_DISTANCE = 1e-3;

const value = (q: Fraction): number => Number(q.numerator) / Number(q.denominator);
const someFraction = (random: Random): Fraction => fraction(BigInt(pick(random, SMALL)), BigInt(pick(random, DENOMINATORS)));
const somePolynomial = (random: Random, below: number): RationalPolynomial =>
  trim(Array.from({ length: 1 + Math.floor(random() * below) }, () => (random() < 0.3 ? fraction(0n) : someFraction(random))));

interface Shape {
  integral: BinomialIntegral;
  root: number;
}

const termValue = ({ integral, root }: Shape, term: RadicalTerm): number => {
  const wave = term.wave === "ONE" ? 1 : (term.wave === "COS" ? Math.cos : Math.sin)((Math.PI * term.turn) / integral.n);
  return value(term.coefficient) * root ** term.rootPower * wave;
};
const sumValue = (shape: Shape, terms: readonly RadicalTerm[]): number => terms.reduce((sum, term) => sum + termValue(shape, term), 0);

/** F′(x) of Σ log·ln qₖ + atan·atan(…) + logAbs·ln|D| + realRatio·ln|(t − 1)/(t + 1)|, t = x/R. */
function derivativeAt(shape: Shape, a: Fraction, b: Fraction, x: number): number {
  const { integral, root } = shape;
  const t = x / root;
  const pairs = integral.pairs.reduce((sum, pair) => {
    const [u, v] = [Math.cos((Math.PI * pair.turn) / integral.n), Math.sin((Math.PI * pair.turn) / integral.n)];
    const q = (t - u) ** 2 + v ** 2;
    return sum + (sumValue(shape, pair.log) * 2 * (t - u)) / q + (sumValue(shape, pair.atan) * v) / q;
  }, 0);
  const d = value(a) * x ** integral.n + value(b);
  const logAbs = (sumValue(shape, integral.logAbs) * value(a) * integral.n * x ** (integral.n - 1)) / d;
  const ratio = sumValue(shape, integral.realRatio) * (1 / (t - 1) - 1 / (t + 1));
  return logAbs + (pairs + ratio) / root;
}

const polynomialAt = (p: RationalPolynomial, x: number): number => p.reduce((sum, c, j) => sum + value(c) * x ** j, 0);

describe(`binomialIntegral (seed ${SEED}; rerun with BINOMIAL_SEED=${SEED})`, () => {
  it("differentiates back to p/(a·xⁿ + b) for both signs of b/a, odd and even n", () => {
    forTrials(SEED, TRIALS, (random) => {
      const n = pick(random, DEGREES);
      const [a, b, p] = [someFraction(random), someFraction(random), somePolynomial(random, n)];
      const integral = binomialIntegral(p, a, b, n);
      assert.ok(integral !== null, `seed ${SEED}`);
      const shape = { integral, root: value(integral.radicand) ** (1 / n) };
      const x = Math.round((random() * 8 - 4) * 100) / 100;
      if (Math.abs(Math.abs(x) - shape.root) < ROOT_DISTANCE) return;
      const expected = polynomialAt(p, x) / (value(a) * x ** n + value(b));
      const actual = derivativeAt(shape, a, b, x);
      assert.ok(Math.abs(actual - expected) <= AGREEMENT * Math.max(1, Math.abs(expected)), `seed ${SEED}: n ${n} at ${x}: ${actual} vs ${expected}`);
    });
  });

  it("declines n below 3, a numerator of degree n or more, and a zero a or b", () => {
    assert.equal(binomialIntegral([ONE], ONE, ONE, 2), null);
    assert.equal(binomialIntegral([ONE, ONE, ONE, ONE], ONE, ONE, 3), null);
    assert.equal(binomialIntegral([ONE], fraction(0n), ONE, 3), null);
    assert.equal(binomialIntegral([ONE], ONE, fraction(0n), 3), null);
  });

  it("decides the real roots in integers: one for odd n, two for even n with b/a < 0, none for even n with b/a > 0", () => {
    const real = (n: number, b: bigint): [number, number] => {
      const integral = binomialIntegral([ONE], ONE, fraction(b), n);
      return [integral?.logAbs.length ?? -1, integral?.realRatio.length ?? -1];
    };
    assert.deepEqual(real(3, 2n), [1, 0]);
    assert.deepEqual(real(3, -2n), [1, 0]);
    assert.deepEqual(real(4, 1n), [0, 0]);
    assert.deepEqual(real(4, -2n), [0, 1]);
    // 1/(x³ + 2): R/6·ln|D|, the pair at π/3 with ln q's factor −R/4 and atan's R·sin(π/3)/3.
    const third = fraction(1n, 3n);
    assert.deepEqual(binomialIntegral([ONE], ONE, fraction(2n), 3), {
      n: 3,
      radicand: fraction(2n),
      logAbs: [{ coefficient: fraction(1n, 6n), rootPower: 1, wave: "ONE", turn: 3 }],
      pairs: [
        {
          turn: 1,
          log: [
            { coefficient: fraction(-1n, 6n), rootPower: 1, wave: "COS", turn: 1 },
            { coefficient: fraction(-1n, 6n), rootPower: 1, wave: "ONE", turn: 3 },
          ],
          atan: [{ coefficient: third, rootPower: 1, wave: "SIN", turn: 1 }],
        },
      ],
      realRatio: [],
    });
  });
});
