// Polynomials with double coefficients combined by the engine's own steps, and whether an exact polynomial agrees with
// one (symbolic-float-polynomial.ts). Seeded whole-number polynomials check that the double steps reach the exact
// coefficients wherever no step rounds. Rerun with FLOAT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fraction, polyAdd, polyMultiply, polyPower, type RationalPolynomial } from "../../src/engine/functions/rational-polynomial-math.ts";
import { coefficientsAgree, floatAdd, floatMultiply, floatNegate, floatPower, floatSubtract } from "../../src/engine/functions/symbolic-float-polynomial.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["FLOAT_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
const LONGEST = 4;
const SMALL_POWER = 3;
const WHOLE = [-3, -2, -1, 0, 1, 2, 5];
// Below the smallest normal double: the engine's * flushes it to 0, its + keeps it.
const SUBNORMAL = 2 ** -1070;

const exactOf = (p: readonly number[]): RationalPolynomial => p.map((c) => fraction(BigInt(c)));
const wholePolynomial = (random: Random): number[] => Array.from({ length: 1 + Math.floor(random() * LONGEST) }, () => pick(random, WHOLE));

describe("the double polynomial steps", () => {
  it("add, subtract and multiply coefficient by coefficient, a missing coefficient being 0", () => {
    assert.deepEqual(floatAdd([1, 2], [3]), [4, 2]);
    assert.deepEqual(floatSubtract([1], [1, 2]), [0, -2]);
    assert.deepEqual(floatMultiply([1, 1], [-1, 1]), [-1, 0, 1]);
    assert.deepEqual(floatMultiply([], [1, 2]), []);
    assert.deepEqual(floatPower([1, 1], 2), [1, 2, 1]);
    assert.deepEqual(floatPower([2, 3], 0), [1]);
  });

  it("keep the engine's rounding: 0.1 + 0.2 − 0.3 is not 0, a subnormal product is, and a subnormal sum is not", () => {
    assert.deepEqual(floatSubtract(floatAdd([0.1], [0.2]), [0.3]), [0.1 + 0.2 - 0.3]);
    assert.deepEqual(floatMultiply([SUBNORMAL * 2 ** 10], [2 ** -10]), [0]);
    assert.deepEqual(floatAdd([SUBNORMAL], [0]), [SUBNORMAL]);
  });

  it("negate as the engine's unary minus does, which leaves a value its zero test reads as 0 positive", () => {
    assert.deepEqual(floatNegate([1, -2, 0]), [-1, 2, 0]);
    assert.deepEqual(floatNegate([SUBNORMAL]), [SUBNORMAL]);
    assert.deepEqual(floatNegate([-SUBNORMAL]), [SUBNORMAL]);
  });

  it(`reach the exact coefficients of seeded whole-number polynomials (seed ${SEED}; rerun with FLOAT_SEED=${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const [a, b] = [wholePolynomial(random), wholePolynomial(random)];
      const n = Math.floor(random() * SMALL_POWER);
      const label = `seed ${SEED}: ${JSON.stringify([a, b, n])}`;
      assert.ok(coefficientsAgree(polyAdd(exactOf(a), exactOf(b)), floatAdd(a, b)), label);
      assert.ok(coefficientsAgree(polyMultiply(exactOf(a), exactOf(b)), floatMultiply(a, b)), label);
      assert.ok(coefficientsAgree(polyPower(exactOf(a), n), floatPower(a, n)), label);
    });
  });
});

describe("coefficientsAgree", () => {
  it("agrees up to rounding, and where the exact polynomial is shorter only with zeros beyond it", () => {
    assert.ok(coefficientsAgree([fraction(3n, 10n)], [0.1 + 0.2]));
    assert.ok(coefficientsAgree([fraction(1n)], [1, 0, 0]));
    assert.ok(coefficientsAgree([], []));
    assert.ok(coefficientsAgree([], [0]));
    assert.ok(coefficientsAgree([fraction(0n), fraction(2n)], [0, 2]));
  });

  it("disagrees where a coefficient the exact polynomial reads as 0 is not 0, or one differs past rounding", () => {
    assert.ok(!coefficientsAgree([], [0.1 + 0.2 - 0.3]));
    assert.ok(!coefficientsAgree([fraction(1n)], [1, (0.1 + 0.2 - 0.3) * 2 ** 54]));
    assert.ok(!coefficientsAgree([fraction(0n), fraction(1n)], [0, 2]));
    assert.ok(!coefficientsAgree([fraction(1n), fraction(1n)], [1]));
    assert.ok(!coefficientsAgree([fraction(2n)], [Number.POSITIVE_INFINITY]));
    assert.ok(!coefficientsAgree([fraction(2n)], [Number.NaN]));
  });
});
