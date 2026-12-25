/**
 * The bounded start f₀^m and Miller's step of taylor-power-start-math.ts: the start against powers of two worked by
 * hand (2^(−q·m) with a half power of √2), its bound covering the true value and within the route's limit, and the
 * inputs it refuses; the generated checks hold the bounds against exact rationals. Rerun them with
 * TAYLOR_POWER_START_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { boundedPowerStart, powerStep } from "../../src/engine/functions/taylor-power-start-math.ts";
import { exact, UNBOUNDED, type Bounded } from "../../src/engine/functions/rangeKeptRecurrence.ts";
import type { ScaledNumber } from "../../src/engine/functions/scaledNumber.ts";
import { minus, rationalOf, times, type Rational } from "./exactRational.ts";
import { forTrials, type Random } from "./seededRandom.ts";

const ROUTE_LIMIT = 2 ** -40;
const SEED = Number(process.env["TAYLOR_POWER_START_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
// Whole powers up to this size, whose exact value is a rational of a few thousand bits, and whose exponential
// e^(m·ln(mantissa)) stays a normal double.
const LARGEST_WHOLE_POWER = 600;
const LONGEST = 50;
const LARGEST_WEIGHT_POWER = 1000;

/** a / b for scaled a and b, as a double near 1. */
const ratio = (a: ScaledNumber, b: ScaledNumber): number => (a.mantissa / b.mantissa) * 2 ** (a.exponent - b.exponent);

/** Whether the bound holds `expected` and is itself within the route's limit of the value. */
function holds(start: Bounded, expected: ScaledNumber): boolean {
  const relativeBound = ratio(start.uncertainty, start.value);
  return Math.abs(ratio(expected, start.value) - 1) <= relativeBound && relativeBound <= ROUTE_LIMIT;
}

describe("boundedPowerStart", () => {
  it("forms a power below the doubles from its mantissa and exponent", () => {
    assert.ok(holds(boundedPowerStart(2 ** -300, 2.5), { mantissa: 1, exponent: -750 }));
    assert.ok(holds(boundedPowerStart(2 ** -301, 2.5), { mantissa: Math.SQRT2, exponent: -753 }));
    assert.ok(holds(boundedPowerStart(2 ** -400, 3), { mantissa: 1, exponent: -1200 }));
    assert.ok(holds(boundedPowerStart(2 ** 600, -2), { mantissa: 1, exponent: -1200 }));
    // e·m = −1001 − 1001·EPS, whose low part TwoProduct keeps: dropped, it moves the power by about 16 EPS.
    assert.ok(holds(boundedPowerStart(2 ** -1001, 1 + Number.EPSILON), { mantissa: 2 ** (-1001 * Number.EPSILON), exponent: -1001 }));
  });

  it("agrees with Math.pow where the power is a normal double", () => {
    [
      [0.3, 2.5],
      [7, 1.5],
      [1e-10, 3.25],
      [3, -0.5],
    ].forEach(([f0 = 0, m = 0]) => assert.ok(holds(boundedPowerStart(f0, m), { mantissa: f0 ** m, exponent: 0 }), `${f0}^${m}`));
  });

  it("is unbounded for a base not above 0, an exponent no finite number, a power past the bounded route's exponents, or an exponential that is no normal double", () => {
    [
      [0, 2.5],
      [-1, 2.5],
      [Number.NaN, 2],
      [0.5, Number.NaN],
      [0.5, Number.POSITIVE_INFINITY],
      [1e-200, 1e300],
      [1.5, -1900],
      [1.5, -1830],
      [1.5, 1900],
    ].forEach(([f0 = 0, m = 0]) => assert.deepEqual(boundedPowerStart(f0, m), UNBOUNDED, `${f0}^${m}`));
  });
});

/** A scaled number exactly. */
const rationalOfScaled = ({ mantissa, exponent }: ScaledNumber): Rational =>
  times(rationalOf(mantissa), exponent >= 0 ? { numerator: 1n << BigInt(exponent), denominator: 1n } : { numerator: 1n, denominator: 1n << BigInt(-exponent) });

/** |a − b| ≤ c, cross-multiplied without reducing, as the powers here run to thousands of bits. */
function withinOf(a: Rational, b: Rational, c: Rational): boolean {
  const difference = a.numerator * b.denominator - b.numerator * a.denominator;
  const size = difference < 0n ? -difference : difference;
  return size * c.denominator <= c.numerator * a.denominator * b.denominator;
}

/** Whether a bound holds `exact`: |value − exact| ≤ uncertainty. */
const enclosed = ({ value, uncertainty }: Bounded, exact: Rational): boolean => withinOf(rationalOfScaled(value), exact, rationalOfScaled(uncertainty));

/** f₀^n exactly for a whole n. */
function exactWholePower(f0: number, n: number): Rational {
  const { numerator, denominator } = rationalOf(f0);
  const [top, bottom] = [numerator ** BigInt(Math.abs(n)), denominator ** BigInt(Math.abs(n))];
  return n >= 0 ? { numerator: top, denominator: bottom } : { numerator: bottom, denominator: top };
}

const signed = (random: Random, size: number): number => (random() < 1 / 2 ? -1 : 1) * size;

describe("the start's and the weights' bounds against exact rationals", () => {
  // Its exponential rounds about 12 EPS from 1.75^100, past a flat allowance of a few EPS.
  it("holds 1.75^100 and 1.75^−100", () => {
    assert.ok(enclosed(boundedPowerStart(1.75, 100), exactWholePower(1.75, 100)));
    assert.ok(enclosed(boundedPowerStart(1.75, -100), exactWholePower(1.75, -100)));
  });

  it(`holds f₀^m for a whole m (seed ${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const f0 = (1 + random()) * 2 ** Math.floor(random() * 200 - 100);
      const m = signed(random, 1 + Math.floor(random() * LARGEST_WHOLE_POWER));
      const start = boundedPowerStart(f0, m);
      assert.ok(start === UNBOUNDED || enclosed(start, exactWholePower(f0, m)), `seed ${SEED}: ${f0}^${m}`);
    });
  });

  // Math.log2 rounds this allowance's log down to a whole number, a power of two below it.
  it("rounds the allowance up for m = 2 + 2^−50", () => {
    const m = 2 + 2 ** -50;
    const { value, uncertainty } = boundedPowerStart(1.5, m);
    assert.ok(ratio(uncertainty, value) >= (2 * m + 4) * Number.EPSILON);
  });

  // (2^−53 + 1)·1 − 1 rounds to 0, a whole 2^−53 from the exact weight.
  it("holds a weight whose m is lost beside 1", () => {
    const [first] = powerStep([1, 1], 2 ** -53, 1, () => exact(1)).products;
    const weight = first?.[0] ?? UNBOUNDED;
    assert.ok(enclosed(weight, rationalOf(2 ** -53)), JSON.stringify(weight));
  });

  it(`holds (m + 1)·j − k for a non-whole m (seed ${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const m = signed(random, random() * 2 ** Math.floor(random() * 2 * Math.log2(LARGEST_WEIGHT_POWER) - Math.log2(LARGEST_WEIGHT_POWER)));
      const k = 1 + Math.floor(random() * LONGEST);
      const j = 1 + Math.floor(random() * k);
      if (Number.isInteger(m)) return;
      const step = powerStep(
        Array.from({ length: k + 1 }, () => 1),
        m,
        k,
        () => exact(1),
      );
      const weight = step.products[j - 1]?.[0] ?? UNBOUNDED;
      const exactWeight = minus(times(minus(rationalOf(m), { numerator: -1n, denominator: 1n }), rationalOf(j)), rationalOf(k));
      assert.ok(enclosed(weight, exactWeight), `seed ${SEED}: m = ${m}, j = ${j}, k = ${k}`);
    });
  });
});

describe("powerStep", () => {
  const known = (j: number): Bounded => exact(j + 1);

  it("starts at the bounded start", () => {
    assert.deepEqual(powerStep([2 ** -300, 1], 2.5, 0, known), { products: [[boundedPowerStart(2 ** -300, 2.5)]], divisors: [] });
  });

  it("takes Miller's weights (m + 1)·j − k, exactly for a whole m, over k·f₀", () => {
    const step = powerStep([0.5, 3, 5], 3, 2, known);
    assert.deepEqual(step.divisors, [2, 0.5]);
    assert.deepEqual(step.products, [
      [exact(2), exact(3), exact(2)],
      [exact(6), exact(5), exact(1)],
    ]);
  });

  it("bounds a fractional m's weights by their rounding", () => {
    const [first] = powerStep([0.5, 3], 0.1, 1, known).products;
    const weight = first?.[0];
    assert.ok(weight !== undefined && weight.uncertainty.mantissa > 0, JSON.stringify(weight));
    assert.ok(Math.abs(ratio(weight.value, { mantissa: 0.1, exponent: 0 }) - 1) <= ratio(weight.uncertainty, weight.value), JSON.stringify(weight));
  });
});
