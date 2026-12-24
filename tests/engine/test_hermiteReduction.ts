// Hermite's reduction (hermite-reduction-math.ts): over generated p, squarefree D and m, the rational part and the
// remainder differentiate back to p/Dᵐ exactly; and the inputs it declines. Rerun with HERMITE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { hermiteReduction, type HermiteReduction } from "../../src/engine/functions/hermite-reduction-math.ts";
import {
  fraction,
  polyAdd,
  polyDerivative,
  polyGcd,
  polyMultiply,
  polyPower,
  polyScale,
  polySubtract,
  trim,
  type RationalPolynomial,
} from "../../src/engine/functions/rational-polynomial-math.ts";
import type { Fraction } from "../../src/engine/functions/rational-math.ts";
import { forTrials, type Random } from "./seededRandom.ts";

const seed = Number(process.env["HERMITE_SEED"] ?? 555);
const TRIALS = 60;
const MAX_DEGREE = 6;
const MAX_POWER = 4;
const COEFFICIENT_RANGE = 7;

const integer = (random: Random): bigint => BigInt(Math.floor(random() * (2 * COEFFICIENT_RANGE + 1)) - COEFFICIENT_RANGE);
const polynomialOf = (random: Random, degree: number): Fraction[] => trim(Array.from({ length: degree + 1 }, () => fraction(integer(random))));

/** Dᵐ·(d/dx Σ Nₖ/Dᵏ + r/D) = Σ (Nₖ′·D − k·Nₖ·D′)·Dᵐ⁻ᵏ⁻¹ + r·Dᵐ⁻¹. */
function cleared({ rational, remainder }: HermiteReduction, denominator: RationalPolynomial, power: number): Fraction[] {
  const slope = polyDerivative(denominator);
  const parts = rational.map(({ numerator, power: k }) =>
    polyMultiply(
      polySubtract(polyMultiply(polyDerivative(numerator), denominator), polyScale(polyMultiply(numerator, slope), fraction(BigInt(k)))),
      polyPower(denominator, power - k - 1),
    ),
  );
  return parts.reduce((sum, part) => polyAdd(sum, part), polyMultiply(remainder, polyPower(denominator, power - 1)));
}

const isSquarefree = (denominator: RationalPolynomial): boolean => polyGcd(denominator, polyDerivative(denominator)).length === 1;

describe("Hermite's reduction of ∫p/Dᵐ", () => {
  it(`differentiates back to p/Dᵐ exactly, with a proper remainder (seed ${seed})`, () => {
    forTrials(seed, TRIALS, (random) => {
      const denominator = polynomialOf(random, 1 + Math.floor(random() * MAX_DEGREE));
      const power = 1 + Math.floor(random() * MAX_POWER);
      const p = polynomialOf(random, Math.floor(random() * power * (denominator.length - 1)));
      const where = `seed ${seed}: ${JSON.stringify([p, denominator, power], (_, v: unknown) => (typeof v === "bigint" ? String(v) : v))}`;
      const reduced = hermiteReduction(p, denominator, power);
      if (denominator.length < 2 || !isSquarefree(denominator)) return assert.equal(reduced, null, where);
      assert.ok(reduced !== null, where);
      assert.deepEqual(cleared(reduced, denominator, power), trim(p), where);
      assert.ok(reduced.remainder.length < denominator.length, where);
      assert.ok(
        reduced.rational.every(({ numerator, power: k }) => numerator.length > 0 && numerator.length < denominator.length && k >= 1 && k < power),
        where,
      );
    });
  });

  it("leaves a power of 1 as it is, with no rational part", () => {
    const [p, d] = [
      [fraction(1n), fraction(2n)],
      [fraction(2n), fraction(0n), fraction(0n), fraction(1n)],
    ];
    assert.deepEqual(hermiteReduction(p, d, 1), { rational: [], remainder: p });
  });

  it("writes ∫1/(x³ + 2)² as x/(6(x³ + 2)) + ∫(1/3)/(x³ + 2)", () => {
    const reduced = hermiteReduction([fraction(1n)], [fraction(2n), fraction(0n), fraction(0n), fraction(1n)], 2);
    assert.deepEqual(reduced, { rational: [{ numerator: [fraction(0n), fraction(1n, 6n)], power: 1 }], remainder: [fraction(1n, 3n)] });
  });

  it("declines a D that is not squarefree, a constant D, a power that is not an integer of 1 or more and a numerator of degree m·deg D or more", () => {
    const [one, two] = [fraction(1n), fraction(2n)];
    const line = [one, one];
    assert.equal(hermiteReduction([one], polyMultiply(line, line), 2), null);
    assert.equal(hermiteReduction([], [two], 2), null);
    [0, 1.5, 2.5, Number.NaN, Number.POSITIVE_INFINITY].forEach((power) => assert.equal(hermiteReduction([one], line, power), null, String(power)));
    assert.equal(hermiteReduction([one, one, one], line, 2), null);
  });
});
