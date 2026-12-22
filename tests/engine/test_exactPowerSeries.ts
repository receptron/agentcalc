/**
 * The exact route of a^r: for a whole r up to the route's limit its start a_0^r is exact, so every coefficient must be
 * the exact coefficient of the doubles given, rounded once, which an oracle in BigInt fractions (sharing no code with
 * the engine) gives. For any
 * other r, fixed cases from tests/tools/generate_taylor_power_reference.py (mpmath from the inputs as doubles).
 * Rerun with EXACT_POWER_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { exactPowerSeries } from "../../src/engine/functions/exact-power-series-math.ts";
import { roundedToDouble } from "./exactDyadic.ts";
import { dividedBy, plus, rationalOf, times, type Rational } from "./exactRational.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["EXACT_POWER_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 400;
const LONGEST = 7;
const WHOLE_EXPONENTS = [-3, -2, -1, 1, 2, 3, 4];
// Most near the ends of the doubles, where the plain recurrence overflows or underflows.
const DECADES = [-320, -300, -150, -20, 0, 20, 150, 300, 307];
const ZERO_SHARE = 0.25;
// Bits of a quotient kept before rounding, past a double's own; a sticky bit stands for the rest.
const QUOTIENT_BITS = 64;

const ZERO = rationalOf(0);
const ONE = rationalOf(1);
const at = (series: readonly Rational[], k: number): Rational => series[k] ?? ZERO;
const sumOf = (terms: readonly Rational[]): Rational => terms.reduce(plus, ZERO);
const bitLength = (value: bigint): number => (value === 0n ? 0 : value.toString(2).length);

/** The double nearest a fraction, rounded once. */
function nearestDouble({ numerator, denominator }: Rational): number {
  const magnitude = numerator < 0n ? -numerator : numerator;
  const shift = Math.max(0, QUOTIENT_BITS + bitLength(denominator) - bitLength(magnitude));
  const scaledUp = magnitude << BigInt(shift);
  const integer = ((scaledUp / denominator) << 1n) | (scaledUp % denominator === 0n ? 0n : 1n);
  return roundedToDouble({ integer: numerator < 0n ? -integer : integer, power: -shift - 1 });
}

const wholePower = (base: Rational, n: number): Rational =>
  Array.from({ length: Math.abs(n) }).reduce<Rational>((power) => (n > 0 ? times(power, base) : dividedBy(power, base)), ONE);

/** p_k = (1/(k·a_0)) Σ_j (r·j + j − k)·a_j·p_{k−j} from p_0 = a_0^r, every step a fraction. */
function oracle(a: readonly number[], r: number): number[] {
  const terms = a.map(rationalOf);
  const exponent = rationalOf(r);
  const coefficients = terms.slice(1).reduce<Rational[]>(
    (done, _, i) => {
      const k = i + 1;
      const weighted = Array.from({ length: k }, (_unused, m) => {
        const j = m + 1;
        const weight = plus(times(exponent, rationalOf(j)), rationalOf(j - k));
        return times(times(weight, at(terms, j)), at(done, k - j));
      });
      return [...done, dividedBy(sumOf(weighted), times(rationalOf(k), at(terms, 0)))];
    },
    [wholePower(at(terms, 0), r)],
  );
  return coefficients.map(nearestDouble);
}

const coefficient = (random: Random): number => (random() < ZERO_SHARE ? 0 : (random() < 1 / 2 ? -1 : 1) * (1 + random()) * 10 ** pick(random, DECADES));

/** A series whose start is a moderate double, so its whole powers are normal ones. */
function drawSeries(random: Random): number[] {
  const length = 1 + Math.floor(random() * LONGEST);
  const start = (random() < 1 / 2 ? -1 : 1) * (1 + random()) * 10 ** pick(random, [-100, -10, 0, 10, 100]);
  return [start, ...Array.from({ length: length - 1 }, () => coefficient(random))];
}

describe("the exact route of a power", () => {
  it(`answers a whole power's coefficients as the exact ones rounded once (seed ${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const r = pick(random, WHOLE_EXPONENTS);
      const a = drawSeries(random);
      const [answer, expected] = [exactPowerSeries(a, r), oracle(a, r)];
      expected.forEach((value, k) =>
        assert.ok(
          Object.is(answer[k], value) || (value === 0 && answer[k] === 0),
          `seed ${SEED}: (${JSON.stringify(a)})^${r}: ${JSON.stringify(answer)}, expected ${JSON.stringify(expected)}`,
        ),
      );
    });
  });

  it("keeps an odd power's sign for a negative start, and inverts for a negative power", () => {
    assert.deepEqual(exactPowerSeries([-3, 1e300, 0], 3), oracle([-3, 1e300, 0], 3));
    assert.deepEqual(exactPowerSeries([-3, 1, 0], -1), [-1 / 3, -1 / 9, -1 / 27]);
    assert.deepEqual(exactPowerSeries([2, 1e-300, 1e300], -2), oracle([2, 1e-300, 1e300], -2));
  });

  it("answers a series of one coefficient, and zeros past a polynomial's degree", () => {
    assert.deepEqual(exactPowerSeries([7], 2), [49]);
    assert.deepEqual(exactPowerSeries([1, 1e200, 0, 0, 0], 2), [1, 2e200, Infinity, 0, 0]);
  });

  it("answers a coefficient past the largest double as Infinity and one below the smallest as 0", () => {
    assert.deepEqual(exactPowerSeries([1, 1e300], 2), [1, 2e300]);
    assert.equal(exactPowerSeries([1, 1e300, 1e300], 2)[2], Infinity);
    assert.equal(exactPowerSeries([1, 0, 1e-320], 0.5)[2], 5e-321);
    assert.equal(exactPowerSeries([1, 0, 5e-324], 0.5)[2], 0);
  });

  it(`answers every coefficient as a number or an infinity, whatever the exponent (seed ${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const r = (random() < 1 / 2 ? -1 : 1) * (1 + random()) * 10 ** pick(random, [-300, -17, 0, 2, 17, 300]);
      // Starts at or next to 1 keep a huge r's power a normal number.
      const drawn = drawSeries(random).map(Math.abs);
      const a = [pick(random, [1, 1 + Number.EPSILON, 1 - Number.EPSILON / 2, drawn[0] ?? 1]), ...drawn.slice(1)];
      const label = `seed ${SEED}: (${JSON.stringify(a)})^${r}`;
      if (Number.isFinite(a[0] ** r) && Math.abs(a[0] ** r) >= Number.MIN_VALUE * 2 ** 52) {
        exactPowerSeries(a, r).forEach((value) => assert.ok(!Number.isNaN(value), label));
      }
    });
  });

  it("starts from a_0^r at either end of the doubles and next to 1, where a huge exponent magnifies its error", () => {
    assert.deepEqual(exactPowerSeries([Number.MAX_VALUE, 1, 0], 0.5), [1.3407807929942596e154, 3.7291703656001034e-155, -0]);
    assert.deepEqual(exactPowerSeries([Number.MAX_VALUE, 1, 0], -0.5), [7.458340731200207e-155, -0, 0]);
    // A quarter power takes the double-double start, its exponent read from the largest double's bits.
    assert.deepEqual(exactPowerSeries([Number.MAX_VALUE, 1, 0], 0.25), [1.157920892373162e77, 1.6102871923992833e-232, -0]);
    assert.deepEqual(exactPowerSeries([1 - 2 ** -53, 1e300], 1e18), [6.076124616751106e-49, 6.076124616751107e269]);
    assert.deepEqual(exactPowerSeries([1 + 2 ** -52, 1e300], -1e18), [3.691929035829014e-97, -3.691929035829014e221]);
  });

  it("keeps a negative start's sign past the whole powers formed exactly, and rounds a half power's tie to even", () => {
    assert.deepEqual(exactPowerSeries([-1, 1], -1025), [-1, -1025]);
    // x's coefficient is 1.5 of the smallest subnormal, which an approximate start would round either way.
    assert.deepEqual(exactPowerSeries([9, 9 * Number.MIN_VALUE], 0.5), [3, 2 * Number.MIN_VALUE]);
  });

  it("answers a power that is not whole, and a whole one past the exact start's limit, from mpmath's values", () => {
    assert.deepEqual(exactPowerSeries([1e308, 1e308, 5.1e307], 0.001), [2.032357010936222, 0.002032357010936222, 2.13397486148304e-5]);
    assert.deepEqual(exactPowerSeries([1 + 2 ** -40, 1e-300, 1e300], 2000), [1.0000000018189894, 2.0000000036361597e-297, 2.00000000363616e303]);
  });
});
