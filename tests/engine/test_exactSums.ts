// The exact pieces META.ANALYSIS pools with: Σ cᵢ/dᵢ over a shared odd denominator, and an interval end
// centre ± c·√s rounded once.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { forTrials, type Random } from "./seededRandom.ts";
import { inverseSums, nearestQuotients, scaledBy } from "../../src/engine/functions/inverse-sums-math.ts";
import { nearestEndOf } from "../../src/engine/functions/exact-interval-math.ts";
import { nearestFallingRoot, type SignAt } from "../../src/engine/functions/falling-root-math.ts";
import { OVERFLOW_UNITS } from "../../src/engine/functions/double-bits-math.ts";
import { integerRoot, nearestOf, plus, ratio, unitsOf, UNIT_EXPONENT, type Rational } from "../../src/engine/functions/exactRational.ts";

const seed = Number(process.env["EXACT_SUMS_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 60;
const MAX_TERMS = 9;
const MAX_POWER = 1100;
const MAX_ODD_BITS = 80;
const CRITICAL = 1.9599639845400545;
const REFERENCE_EXTRA_BITS = 4096n;
const UNIT_DENOMINATOR = 1n << BigInt(UNIT_EXPONENT);

const sameValue = (a: Rational, b: Rational): boolean => a.numerator * b.denominator === b.numerator * a.denominator;
const naiveSum = (terms: readonly Rational[]): Rational => terms.reduce(plus, ratio(0n, 1n));
const WORD_BITS = 30;
const randomBits = (random: Random, bits: number): bigint =>
  Array.from({ length: Math.ceil(bits / WORD_BITS) }, () => BigInt(Math.floor(random() * 2 ** WORD_BITS))).reduce(
    (sum, word) => (sum << BigInt(WORD_BITS)) | word,
    0n,
  );
const denominatorOf = (random: Random): bigint =>
  ((randomBits(random, 1 + Math.floor(random() * MAX_ODD_BITS)) << 1n) | 1n) << BigInt(Math.floor(random() * MAX_POWER));

/** The end the slow way: √s to REFERENCE_EXTRA_BITS digits, far past where any test's ends round apart. */
function referenceEnd(centre: Rational, spreadSquared: Rational, critical: number, direction: number): number {
  const root = integerRoot((spreadSquared.numerator << (2n * REFERENCE_EXTRA_BITS)) / spreadSquared.denominator);
  const finerCentre = ratio(centre.numerator << REFERENCE_EXTRA_BITS, centre.denominator);
  return nearestOf(plus(finerCentre, ratio(BigInt(direction) * unitsOf(critical) * root, UNIT_DENOMINATOR)), UNIT_EXPONENT + Number(REFERENCE_EXTRA_BITS));
}

describe("inverseSums", () => {
  it("adds one fraction, and fractions whose denominators are powers of two", () => {
    const one = inverseSums([12n], () => [5n]);
    assert.ok(sameValue(scaledBy(one.numerators[0] ?? 0n, one.denominator, one.exponent), ratio(5n, 12n)));
    const powers = inverseSums([1n, 2n, 1n << 1100n], () => [1n]);
    assert.equal(powers.denominator, 1n);
    assert.ok(sameValue(scaledBy(powers.numerators[0] ?? 0n, powers.denominator, powers.exponent), ratio((3n << 1099n) + 1n, 1n << 1100n)));
  });

  it("adds the terms of a denominator met more than once together", () => {
    const sums = inverseSums([3n, 5n, 3n, 3n << 600n, 5n], (index) => [BigInt(index + 1)]);
    const expected = ratio(1n * 5n + 3n * 5n + 2n * 3n + 5n * 3n, 15n);
    assert.ok(sameValue(scaledBy(sums.numerators[0] ?? 0n, sums.denominator, sums.exponent), plus(expected, ratio(4n, 3n << 600n))));
    assert.equal(sums.denominator, 3n * 5n * 3n);
  });

  it("keeps a numerator column of 0 and negative numerators exact", () => {
    const sums = inverseSums([3n, 5n], (index) => [0n, index === 0 ? -2n : 7n]);
    assert.equal(sums.numerators[0], 0n);
    assert.ok(sameValue(scaledBy(sums.numerators[1] ?? 0n, sums.denominator, sums.exponent), ratio(11n, 15n)));
  });

  it("scaledBy multiplies or divides by a power of two", () => {
    assert.deepEqual(scaledBy(3n, 5n, 2n), ratio(12n, 5n));
    assert.deepEqual(scaledBy(3n, 5n, -2n), ratio(3n, 20n));
    assert.deepEqual(scaledBy(3n, 5n, 0n), ratio(3n, 5n));
  });

  it(`answers what adding the fractions one by one answers (seed ${seed}; rerun with EXACT_SUMS_SEED=${seed})`, () => {
    forTrials(seed, TRIALS, (random) => {
      const denominators = Array.from({ length: 1 + Math.floor(random() * MAX_TERMS) }, () => denominatorOf(random));
      const numerators = denominators.map(() => [1n, randomBits(random, 64) - randomBits(random, 64)]);
      const sums = inverseSums(denominators, (index) => numerators[index] ?? []);
      assert.equal(sums.denominator % 2n, 1n);
      [0, 1].forEach((column) => {
        const expected = naiveSum(denominators.map((denominator, index) => ratio(numerators[index]?.[column] ?? 0n, denominator)));
        assert.ok(sameValue(scaledBy(sums.numerators[column] ?? 0n, sums.denominator, sums.exponent), expected));
      });
    });
  });
});

// 1 + 2^−53 lies halfway between 1 and the next double, 1 + 2^−52; ties go to 1, the even one.
const HALFWAY_UNITS = unitsOf(1) + (unitsOf(1) >> 53n);
const NEAR_BITS = 200n;

describe("nearestQuotients", () => {
  it("divides one dividend by each denominator, rounding once", () => {
    assert.deepEqual(nearestQuotients(ratio(1n, 1n), [1n, 2n, 3n]), [1, 0.5, 1 / 3]);
    // 5·2^−1100 is below half the least double, 2^−1075.
    assert.deepEqual(nearestQuotients(ratio(5n, 1n << 1100n), [1n, 1n << 1000n]), [0, 0]);
    assert.deepEqual(nearestQuotients(ratio(1n << 1100n, 1n), [1n]), [Infinity]);
  });

  it("divides exactly where the bracket's ends round apart, just past a halfway point", () => {
    // Just above halfway rounds up, though the dividend carried 128 digits is the halfway point, which ties down.
    const justAbove = ratio(HALFWAY_UNITS * 3n * (1n << NEAR_BITS) + 1n, unitsOf(1) * 3n * (1n << NEAR_BITS));
    assert.deepEqual(nearestQuotients(justAbove, [1n]), [1 + 2 ** -52]);
    const justBelow = ratio(HALFWAY_UNITS * 3n * (1n << NEAR_BITS) - 1n, unitsOf(1) * 3n * (1n << NEAR_BITS));
    assert.deepEqual(nearestQuotients(justBelow, [1n]), [1]);
  });

  it(`answers the exact quotient rounded (seed ${seed}; rerun with EXACT_SUMS_SEED=${seed})`, () => {
    forTrials(seed, TRIALS, (random) => {
      const nearHalfway = random() < 0.5;
      const numerator = nearHalfway ? HALFWAY_UNITS * (1n << NEAR_BITS) + randomBits(random, 8) - randomBits(random, 8) : 1n + randomBits(random, 300);
      const dividend = ratio(numerator, nearHalfway ? unitsOf(1) << NEAR_BITS : 1n + randomBits(random, 300));
      const denominators = nearHalfway ? [1n] : Array.from({ length: 1 + Math.floor(random() * MAX_TERMS) }, () => denominatorOf(random));
      assert.deepEqual(
        nearestQuotients(dividend, denominators),
        denominators.map((own) => nearestOf(ratio(dividend.numerator, dividend.denominator * own), 0)),
      );
    });
  });
});

describe("nearestEndOf", () => {
  it("rounds an end exactly halfway to the even double, whichever way it points", () => {
    // From 1e16 (even), ±2·√(1/4) = ±1 lands halfway to 1e16 ± 2, both odd: each end ties back to 1e16.
    const quarter = ratio(1n << BigInt(2 * UNIT_EXPONENT), 4n);
    [-1, 1].forEach((direction) => assert.equal(nearestEndOf(ratio(unitsOf(1e16), 1n), quarter, 2, direction), 1e16, String(direction)));
  });

  it("takes the root finer where its first bracket straddles a halfway point", () => {
    // The centre sits half a step of the first bracket (2^−64 units) below halfway, so the end lies above
    // halfway exactly when √s's next binary digit there is 1; the first bracket's ends round apart either way.
    [2n, 3n, 5n, 6n, 7n].forEach((spread) => {
      const root = integerRoot(spread << 128n);
      const centre = ratio((HALFWAY_UNITS << 65n) - (2n * root + 1n), 1n << 65n);
      const above = (2n * root + 1n) ** 2n < spread << 130n;
      assert.equal(nearestEndOf(centre, ratio(spread, 1n), 1, 1), above ? 1 + 2 ** -52 : 1, String(spread));
    });
  });
  it("is the centre ± c exactly for a spread of 1, and rounds an end on a perfect square once", () => {
    const unitSquared = ratio(1n << BigInt(2 * UNIT_EXPONENT), 1n);
    assert.equal(nearestEndOf(ratio(0n, 1n), unitSquared, CRITICAL, 1), CRITICAL);
    assert.equal(nearestEndOf(ratio(0n, 1n), unitSquared, CRITICAL, -1), -CRITICAL);
    // 1e16 + 1 lies halfway between two doubles; + 1·1 is 1e16 + 2 exactly.
    assert.equal(nearestEndOf(ratio(unitsOf(1e16) + unitsOf(1), 1n), unitSquared, 1, 1), 1e16 + 2);
  });

  it("is infinite past the largest number and 0 where the ends cancel", () => {
    assert.equal(nearestEndOf(ratio(unitsOf(Number.MAX_VALUE), 1n), ratio(unitsOf(1e300) ** 2n, 1n), 1e10, 1), Infinity);
    assert.equal(nearestEndOf(ratio(unitsOf(2), 1n), ratio(4n << BigInt(2 * UNIT_EXPONENT), 1n), 1, -1), 0);
  });

  it(`matches the end taken far finer, and mirrors under negation (seed ${seed}; rerun with EXACT_SUMS_SEED=${seed})`, () => {
    forTrials(seed, TRIALS, (random) => {
      const centre = ratio(
        randomBits(random, 1 + Math.floor(random() * MAX_POWER)) - randomBits(random, 1 + Math.floor(random() * MAX_POWER)),
        1n + randomBits(random, 40),
      );
      const spreadSquared = ratio(1n + randomBits(random, 1 + Math.floor(random() * 2 * MAX_POWER)), 1n + randomBits(random, 40));
      [-1, 1].forEach((direction) => {
        const end = nearestEndOf(centre, spreadSquared, CRITICAL, direction);
        assert.equal(end, referenceEnd(centre, spreadSquared, CRITICAL, direction));
        assert.equal(-end, nearestEndOf(ratio(-centre.numerator, centre.denominator), spreadSquared, CRITICAL, -direction));
      });
    });
  });
});

/** The sign of root − x: a function that falls through 0 at `root` (units of 2^−1074). */
const fallingThrough =
  (root: Rational): SignAt =>
  (units) => {
    const difference = root.numerator * units.denominator - units.numerator * root.denominator;
    return Number(difference > 0n) - Number(difference < 0n);
  };

describe("nearestFallingRoot", () => {
  it("rounds the root to the nearest double from any start, ties to even", () => {
    const third = ratio(unitsOf(1), 3n);
    [-1074, -500, 0, 500, 1023].forEach((start) => assert.equal(nearestFallingRoot(fallingThrough(third), start), 1 / 3, String(start)));
    // Halfway between 1 and 1 + 2^−52 ties to 1; halfway above it, to 1 + 2^−51.
    assert.equal(nearestFallingRoot(fallingThrough(ratio(HALFWAY_UNITS, 1n)), 0), 1);
    assert.equal(nearestFallingRoot(fallingThrough(ratio(HALFWAY_UNITS + (unitsOf(1) >> 52n), 1n)), 0), 1 + 2 ** -51);
  });

  it("finds roots at the ends of the doubles, and none where the root rounds to infinity", () => {
    assert.equal(nearestFallingRoot(fallingThrough(ratio(1n, 3n)), 0), 0);
    assert.equal(nearestFallingRoot(fallingThrough(ratio(2n, 3n)), 0), Number.MIN_VALUE);
    assert.equal(nearestFallingRoot(fallingThrough(ratio(unitsOf(Number.MAX_VALUE), 1n)), 0), Number.MAX_VALUE);
    // Halfway from the largest double to 2^1024 rounds to infinity; just below it, to the largest.
    assert.equal(nearestFallingRoot(fallingThrough(ratio(OVERFLOW_UNITS - 1n, 1n)), 0), Number.MAX_VALUE);
    assert.equal(nearestFallingRoot(fallingThrough(ratio(OVERFLOW_UNITS, 1n)), 0), undefined);
  });

  it(`answers the root rounded once (seed ${seed}; rerun with EXACT_SUMS_SEED=${seed})`, () => {
    forTrials(seed, TRIALS, (random) => {
      const root = ratio(1n + randomBits(random, 1 + Math.floor(random() * 2 * MAX_POWER)), 1n + randomBits(random, 1 + Math.floor(random() * MAX_POWER)));
      const start = Math.floor((random() * 2 - 1) * MAX_POWER);
      const nearest = nearestOf(root, UNIT_EXPONENT);
      assert.equal(nearestFallingRoot(fallingThrough(root), start), nearest === Infinity ? undefined : nearest);
    });
  });
});
