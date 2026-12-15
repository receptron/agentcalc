// The exact polynomial steps behind INTEG.TEXT's inverse-function rule (inverse-integral-math.ts): each result is
// checked by the identity that defines it, over generated exact polynomials, and the edge inputs directly.
// Rerun with INVERSE_INTEGRAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  composedWithLinear,
  integratedPolynomial,
  logParts,
  polynomialAt,
  quadraticParts,
  rootParts,
} from "../../src/engine/functions/inverse-integral-math.ts";
import type { Fraction } from "../../src/engine/functions/rational-math.ts";
import {
  add,
  divide,
  fraction,
  multiply,
  ONE,
  polyAdd,
  polyDerivative,
  polyMultiply,
  polyScale,
  trim,
  ZERO,
  type RationalPolynomial,
} from "../../src/engine/functions/rational-polynomial-math.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["INVERSE_INTEGRAL_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
const LARGEST_DEGREE = 8;
const SMALL = [-3, -2, -1, 0, 1, 2, 5];
const DENOMINATORS = [1, 2, 3, 7];
const MINUS_ONE = fraction(-1n);

const someFraction = (random: Random): Fraction => fraction(BigInt(pick(random, SMALL)), BigInt(pick(random, DENOMINATORS)));
const nonzeroFraction = (random: Random): Fraction => {
  const q = someFraction(random);
  return q.numerator === 0n ? ONE : q;
};
const somePolynomial = (random: Random): RationalPolynomial =>
  trim(Array.from({ length: 1 + Math.floor(random() * (LARGEST_DEGREE + 1)) }, () => someFraction(random)));

const same = (a: RationalPolynomial, b: RationalPolynomial): void => assert.deepEqual(trim(a), trim(b));

describe(`inverse-integral polynomial steps (seed ${SEED})`, () => {
  it("integratedPolynomial is an antiderivative with no constant term", () => {
    forTrials(SEED, TRIALS, (random) => {
      const p = somePolynomial(random);
      const integral = integratedPolynomial(p);
      same(polyDerivative(integral), p);
      assert.deepEqual(integral[0], ZERO);
    });
    same(integratedPolynomial([]), []);
  });

  it("composedWithLinear evaluates as p at the line", () => {
    forTrials(SEED + 1, TRIALS, (random) => {
      const [p, line, t] = [somePolynomial(random), [someFraction(random), someFraction(random)], someFraction(random)];
      const lineAt = add(line[0] ?? ZERO, multiply(line[1] ?? ZERO, t));
      assert.deepEqual(polynomialAt(composedWithLinear(p, line), t), polynomialAt(p, lineAt));
    });
    same(composedWithLinear([], [ONE, ONE]), []);
  });

  it("logParts: (P̃·LN(u) − remainder)′ = p, so P̃′ = p and P̃/u = a·remainder′, with P̃ vanishing at the root", () => {
    forTrials(SEED + 2, TRIALS, (random) => {
      const [p, line] = [somePolynomial(random), [someFraction(random), nonzeroFraction(random)]];
      const { shifted, remainder } = logParts(p, line);
      same(polyDerivative(shifted), p);
      same(
        shifted,
        polyMultiply(polyDerivative(remainder), line).map((c) => divide(c, line[1] ?? ONE)),
      );
      assert.deepEqual(polynomialAt(shifted, divide(multiply(MINUS_ONE, line[0] ?? ZERO), line[1] ?? ONE)), ZERO);
    });
  });

  it("logParts of the zero polynomial is zero", () => {
    assert.deepEqual(logParts([], [ONE, ONE]), { shifted: [], remainder: [], quotient: [] });
  });
});

describe(`inverse-integral remainders in t = u (seed ${SEED})`, () => {
  it("quadraticParts: D·w + 2ε·(log)·t + β = Q, D the derivative of the polynomial part, for w = 1 + εt²", () => {
    forTrials(SEED + 4, TRIALS, (random) => {
      const [q, epsilon] = [somePolynomial(random), pick(random, [ONE, MINUS_ONE, fraction(4n, 9n)])];
      const { polynomial, log, inverse } = quadraticParts(q, epsilon);
      const width = [ONE, ZERO, epsilon];
      const linear = [inverse, multiply(fraction(2n), multiply(epsilon, log))];
      same(polyAdd(polyMultiply(polyDerivative(polynomial), width), linear), q);
      assert.deepEqual(polynomial[0] ?? ZERO, ZERO);
    });
    assert.deepEqual(quadraticParts([], ONE), { remainder: [], quotient: [], polynomial: [], log: ZERO, inverse: ZERO });
    // ∫(t² + 1)/(1 + t²) = t.
    assert.deepEqual(quadraticParts([ONE, ZERO, ONE], ONE), { remainder: [], quotient: [ONE], polynomial: [ZERO, ONE], log: ZERO, inverse: ZERO });
  });

  it("rootParts: S′·w + ε·t·S + λ = Q for every shape", () => {
    forTrials(SEED + 3, TRIALS, (random) => {
      const [q, epsilon, delta] = [somePolynomial(random), pick(random, [ONE, MINUS_ONE]), pick(random, [ONE, MINUS_ONE, fraction(3n, 2n)])];
      const { root, inverse } = rootParts(q, epsilon, delta);
      const width = [delta, ZERO, epsilon];
      const rebuilt = polyAdd(polyAdd(polyMultiply(polyDerivative(root), width), polyScale(polyMultiply([ZERO, ONE], root), epsilon)), [inverse]);
      same(rebuilt, q);
      assert.ok(root.length <= Math.max(q.length - 1, 0));
    });
  });

  it("rootParts of a constant is λ alone, and of zero is nothing", () => {
    assert.deepEqual(rootParts([fraction(5n)], MINUS_ONE, ONE), { root: [], inverse: fraction(5n) });
    assert.deepEqual(rootParts([], ONE, ONE), { root: [], inverse: ZERO });
    // ∫t/√(1 − t²) = −√(1 − t²): S = −1, λ = 0.
    const { root, inverse } = rootParts([ZERO, ONE], MINUS_ONE, ONE);
    same(root, [MINUS_ONE]);
    assert.deepEqual(inverse, ZERO);
  });
});
