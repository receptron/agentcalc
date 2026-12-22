// Polynomials with double coefficients combined by the engine's own steps, and the tests the ratio reader asks of them
// (symbolic-float-polynomial.ts). Seeded whole-number polynomials check that the double steps hold the exact
// coefficients wherever no step rounds. Rerun with FLOAT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fraction, polyAdd, polyMultiply, polyPower, type RationalPolynomial } from "../../src/engine/functions/rational-polynomial-math.ts";
import {
  cancelsPastRounding,
  fitted,
  floatAdd,
  floatDivide,
  floatMultiply,
  floatNegate,
  floatPower,
  floatSubtract,
  heldCoefficients,
  nearestDouble,
  productInputsHeld,
} from "../../src/engine/functions/symbolic-float-polynomial.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["FLOAT_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
const LONGEST = 4;
const SMALL_POWER = 3;
const WHOLE = [-3, -2, -1, 0, 1, 2, 5];
// Below the smallest normal double: the engine's * and / flush it to 0, its + keeps it.
const SUBNORMAL = 2 ** -1070;
const always = (): boolean => true;

const exactOf = (p: readonly number[]): RationalPolynomial => p.map((c) => fraction(BigInt(c)));
const wholePolynomial = (random: Random): number[] => Array.from({ length: 1 + Math.floor(random() * LONGEST) }, () => pick(random, WHOLE));
const allHeld = (exact: RationalPolynomial, float: readonly number[]): boolean => heldCoefficients(exact, float, always).every(Boolean);

describe("the double polynomial steps", () => {
  it("add, subtract, multiply and divide coefficient by coefficient, a missing coefficient being 0", () => {
    assert.deepEqual(floatAdd([1, 2], [3]), [4, 2]);
    assert.deepEqual(floatSubtract([1], [1, 2]), [0, -2]);
    assert.deepEqual(floatMultiply([1, 1], [-1, 1]), [-1, 0, 1]);
    assert.deepEqual(floatMultiply([], [1, 2]), []);
    assert.deepEqual(floatDivide([1, 3], 10), [0.1, 0.3]);
    assert.deepEqual(floatPower([1, 1], 2), [1, 2, 1]);
    assert.deepEqual(floatPower([2, 3], 0), [1]);
    assert.deepEqual(fitted([1, 2, 3], 2), [1, 2]);
    assert.deepEqual(fitted([1], 3), [1, 0, 0]);
  });

  it("keep the engine's rounding: 0.1 + 0.2 − 0.3 is not 0, a subnormal product or quotient is, a subnormal sum is not", () => {
    assert.deepEqual(floatSubtract(floatAdd([0.1], [0.2]), [0.3]), [0.1 + 0.2 - 0.3]);
    assert.deepEqual(floatMultiply([SUBNORMAL * 2 ** 10], [2 ** -10]), [0]);
    assert.deepEqual(floatDivide([SUBNORMAL * 2 ** 10], 2 ** 10), [0]);
    assert.deepEqual(floatAdd([SUBNORMAL], [0]), [SUBNORMAL]);
  });

  it("negate as the engine's unary minus does, which leaves a value its zero test reads as 0 positive", () => {
    assert.deepEqual(floatNegate([1, -2, 0]), [-1, 2, 0]);
    assert.deepEqual(floatNegate([SUBNORMAL]), [SUBNORMAL]);
    assert.deepEqual(floatNegate([-SUBNORMAL]), [SUBNORMAL]);
  });

  it(`hold the exact coefficients of seeded whole-number polynomials (seed ${SEED}; rerun with FLOAT_SEED=${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const [a, b] = [wholePolynomial(random), wholePolynomial(random)];
      const n = Math.floor(random() * SMALL_POWER);
      const label = `seed ${SEED}: ${JSON.stringify([a, b, n])}`;
      assert.ok(allHeld(polyAdd(exactOf(a), exactOf(b)), floatAdd(a, b)), label);
      assert.ok(allHeld(polyMultiply(exactOf(a), exactOf(b)), floatMultiply(a, b)), label);
      assert.ok(allHeld(polyPower(exactOf(a), n), floatPower(a, n)), label);
    });
  });
});

describe("held coefficients", () => {
  it("are the doubles nearest the exact coefficients, where the inputs are held", () => {
    assert.equal(nearestDouble(fraction(1n, 10n)), 0.1);
    assert.equal(nearestDouble(fraction(-3n, 10n)), -0.3);
    assert.deepEqual(heldCoefficients([fraction(1n, 10n), fraction(2n)], [0.1, 2], always), [true, true]);
    assert.deepEqual(heldCoefficients([], [], always), []);
  });

  it("are not where a double is a rounding away, or 0 where the exact one is not, or an input is not held", () => {
    assert.deepEqual(heldCoefficients([fraction(3n, 10n)], [0.1 + 0.2], always), [false]);
    assert.deepEqual(heldCoefficients([fraction(1n)], [Number.NaN], always), [false]);
    assert.deepEqual(heldCoefficients([fraction(1n)], [Number.POSITIVE_INFINITY], always), [false]);
    assert.deepEqual(
      heldCoefficients([fraction(1n), fraction(2n)], [1, 2], (k) => k === 0),
      [true, false],
    );
  });

  it("of a product, ask only the nonzero pairs that multiply into each degree", () => {
    const [a, b] = [[fraction(1n), fraction(0n), fraction(1n)], [fraction(2n)]];
    const held = productInputsHeld(a, [true, false, false], b, [true]);
    assert.deepEqual([0, 1, 2].map(held), [true, true, false]);
    assert.ok(productInputsHeld([], [], b, [false])(0));
  });
});

describe("cancelsPastRounding", () => {
  it("is true for opposite contributions that cancel to 0, or to a result far smaller than they are", () => {
    assert.ok(cancelsPastRounding(fraction(1n), fraction(-1n), fraction(0n)));
    assert.ok(cancelsPastRounding(fraction(100000000000000n), fraction(-99999999999999n), fraction(1n)));
  });

  it("is false for a contribution of 0, contributions of one sign, or a cancellation that keeps most of them", () => {
    assert.ok(!cancelsPastRounding(fraction(0n), fraction(-1n), fraction(-1n)));
    assert.ok(!cancelsPastRounding(fraction(2n), fraction(3n), fraction(5n)));
    assert.ok(!cancelsPastRounding(fraction(3n), fraction(-2n), fraction(1n)));
    assert.ok(!cancelsPastRounding(fraction(3n, 10n), fraction(-1n, 10n), fraction(1n, 5n)));
  });
});
