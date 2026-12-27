/**
 * The coefficients of a^r worked exactly from the doubles given: p_k = p_0 · R_k with R_0 = 1 and
 * R_k = (1/(k·a_0)) Σ_{j=1}^{k} (r·j + j − k)·a_j·R_{k−j}. Every double is a whole number times a power of two, so
 * R_k = N_k / (k!·a_0^k) with N_k a sum of such products, and p_k is rounded once. p_0 = a_0^r is exact for a whole r
 * up to WHOLE_POWER_LIMIT and where a_0 has an exact 2^m-th root and 2^m·r is such a whole number, and p_k is rounded as the exact root of its square for twice r such a whole number and a
 * positive a_0. Otherwise p_0 is carried as a double-double, and p_k is correctly rounded unless it lies within that
 * pair's error of a tie. Pure.
 */

import { ddAdd, ddDivide, ddDivideBy, ddMultiply, ddNegate, ddOf, type DoubleDouble } from "./double-double-math";
import { ddExp, ddTimesPowerOfTwo, LN2_PAIR } from "./double-double-log-math";
import { nearestOf, nearestRootOf, unitsOf, UNIT_EXPONENT } from "./exactRational";
import { timesPowerOfTwo } from "./scaledNumber";

/** integer · 2^power. */
export interface Dyadic {
  readonly integer: bigint;
  readonly power: number;
}

export const ZERO: Dyadic = { integer: 0n, power: 0 };
export const ONE: Dyadic = { integer: 1n, power: 0 };

/** numerator / denominator. */
export interface Quotient {
  readonly numerator: Dyadic;
  readonly denominator: Dyadic;
}

const bitLength = (value: bigint): number => (value === 0n ? 0 : (value < 0n ? -value : value).toString(2).length);

/** A finite double with its trailing zero bits moved into the power, which keeps the products short. */
export function dyadicOf(value: number): Dyadic {
  const units = unitsOf(value);
  if (units === 0n) return ZERO;
  const zeros = bitLength(units & -units) - 1;
  return { integer: units >> BigInt(zeros), power: zeros - UNIT_EXPONENT };
}

export const whole = (value: number | bigint): Dyadic => ({ integer: BigInt(value), power: 0 });
export const times = (a: Dyadic, b: Dyadic): Dyadic => ({ integer: a.integer * b.integer, power: a.power + b.power });

export function plus(a: Dyadic, b: Dyadic): Dyadic {
  if (a.integer === 0n) return b;
  if (b.integer === 0n) return a;
  const power = Math.min(a.power, b.power);
  return { integer: (a.integer << BigInt(a.power - power)) + (b.integer << BigInt(b.power - power)), power };
}

/** first, then next(done, k) for k = 1, 2, …, each from the entries before it. */
function built<T>(length: number, first: T, next: (done: readonly T[], k: number) => T): T[] {
  return Array.from({ length: Math.max(0, length - 1) }).reduce<T[]>(
    (done, _, i) => {
      done.push(next(done, i + 1));
      return done;
    },
    [first],
  );
}

const last = <T>(done: readonly T[], fallback: T): T => done[done.length - 1] ?? fallback;

/** 0!, 1!, …, (length − 1)!. */
export const factorialsUpTo = (length: number): bigint[] => built(length, 1n, (done, k) => last(done, 1n) * BigInt(k));

/** base^0, base^1, …, base^(length − 1). */
export const powersOf = (base: Dyadic, length: number): Dyadic[] => built(length, ONE, (done) => times(last(done, ONE), base));

/** The double nearest numerator / denominator. */
export function nearest(numerator: Dyadic, denominator: Dyadic): number {
  const sign = denominator.integer < 0n ? -1n : 1n;
  const [top, bottom, shift] = [sign * numerator.integer, sign * denominator.integer, numerator.power - denominator.power];
  if (shift >= 0) return nearestOf({ numerator: top << BigInt(shift), denominator: bottom }, 0);
  return nearestOf({ numerator: top, denominator: bottom }, -shift);
}

/** The double nearest sign(s)·√(s²·numerator / denominator), for a positive quotient. */
export function nearestSignedRoot(s: Dyadic, { numerator, denominator }: Quotient): number {
  const top = times(times(s, s), numerator);
  const power = top.power - denominator.power;
  const [integer, evenPower] = power % 2 === 0 ? [top.integer, power] : [2n * top.integer, power - 1];
  const magnitude =
    evenPower >= 0
      ? nearestRootOf({ numerator: integer << BigInt(evenPower), denominator: denominator.integer }, 0)
      : nearestRootOf({ numerator: integer, denominator: denominator.integer }, -evenPower / 2);
  return s.integer < 0n ? -magnitude : magnitude;
}

// A whole power up to this is formed exactly: its integer then has at most this many times a double's digits.
const WHOLE_POWER_LIMIT = 1024;

const isWholeWithinLimit = (value: number): boolean => Number.isInteger(value) && Math.abs(value) <= WHOLE_POWER_LIMIT;

const pairSum = (pair: DoubleDouble): Dyadic => plus(dyadicOf(pair.hi), dyadicOf(pair.lo));

// Terms of ln m = 2·Σ z^(2i+1)/(2i+1), z = (m − 1)/(m + 1), for m within a factor √2 of 1: z² is below 0.03, so the
// first term left out is below the pair's last digit.
const LOG_TERMS = 24;

/** ln m as a pair for m within a factor √2 of 1, from m − 1, which is exact there, so a start near 1 keeps its digits:
 *  ddLog's Newton step subtracts 1 at unit scale, which a huge r would then magnify. */
function logNearOne(m: number): DoubleDouble {
  const z = ddDivide(ddOf(m - 1), ddAdd(ddOf(m), ddOf(1)));
  const zSquared = ddMultiply(z, z);
  const odd = Array.from({ length: LOG_TERMS }, (_, i) => 2 * (LOG_TERMS - i) - 1);
  return ddMultiply(
    z,
    odd.reduce((sum, n) => ddAdd(ddDivideBy(ddOf(2), n), ddMultiply(zSquared, sum)), ddOf(0)),
  );
}

/** ln |x| as a pair: |x| = m·2^e with m within a factor √2 of 1, e read from x's bits, so e·ln 2 and ln m never cancel
 *  by more than half. */
function logPair(x: number): DoubleDouble {
  const bits = dyadicOf(Math.abs(x));
  const below = bitLength(bits.integer) - 1 + bits.power;
  const mantissa = timesPowerOfTwo(Math.abs(x), -below);
  const exponent = mantissa >= Math.SQRT2 ? below + 1 : below;
  return ddAdd(ddMultiply(ddOf(exponent), LN2_PAIR), logNearOne(timesPowerOfTwo(Math.abs(x), -exponent)));
}

// Below this ddExp's Taylor products leave the pairs' range, and e^t is 1 + t far below the pair's last digit.
const TINY_EXPONENT = 2 ** -495;

/** e^t for a pair t, as e^(t − n·ln 2)·2^n: the reduced part is small, and 2^n moves only the power. */
function expPair(t: DoubleDouble): Dyadic {
  const turns = Math.round(t.hi / Math.LN2);
  const reduced = ddAdd(t, ddNegate(ddMultiply(ddOf(turns), LN2_PAIR)));
  const tiny = Math.abs(reduced.hi) < TINY_EXPONENT;
  const unit = tiny ? ddAdd(ddOf(1), reduced) : ddMultiply(ddExp(reduced.hi), ddAdd(ddOf(1), ddOf(reduced.lo)));
  const scaled = pairSum(unit);
  return { integer: scaled.integer, power: scaled.power + turns };
}

/** r·ln|a_0| as a pair, each factor brought near 1 by a power of two first: Dekker's product holds only for factors
 *  well inside the doubles, and r may be near either end of them. */
function exponentPair(r: number, log: DoubleDouble): DoubleDouble {
  if (r === 0 || log.hi === 0) return ddOf(0);
  const [rPower, logPower] = [Math.floor(Math.log2(Math.abs(r))), Math.floor(Math.log2(Math.abs(log.hi)))];
  const product = ddMultiply(ddOf(timesPowerOfTwo(r, -rPower)), ddTimesPowerOfTwo(log, -logPower));
  return ddTimesPowerOfTwo(product, rPower + logPower);
}

const raised = (base: Dyadic, n: number): Dyadic => ({ integer: base.integer ** BigInt(n), power: base.power * n });

const wholePower = (base: Dyadic, n: number): Quotient => {
  const power = raised(base, Math.abs(n));
  return n >= 0 ? { numerator: power, denominator: ONE } : { numerator: ONE, denominator: power };
};

// The most times two divides a double's binary exponent (at most 1074 in size), so the deepest root a start can have.
const MOST_ROOT_HALVINGS = 10;

/** The 2^m-th root of a positive start, exact, with m the fewest halvings that make 2^m·r whole, when that root is a
 *  dyadic and 2^m·r a whole power up to the limit; null otherwise. */
function exactRootPower(start: Dyadic, r: number): Quotient | null {
  const halvings = Array.from({ length: MOST_ROOT_HALVINGS }, (_, i) => i + 1).find((m) => Number.isInteger(r * 2 ** m));
  if (halvings === undefined || start.integer <= 0n) return null;
  const degree = 2 ** halvings;
  const root = Math.round(Number(start.integer) ** (1 / degree));
  if (start.power % degree !== 0 || BigInt(root) ** BigInt(degree) !== start.integer) return null;
  const n = r * degree;
  return isWholeWithinLimit(n) ? wholePower({ integer: BigInt(root), power: start.power / degree }, n) : null;
}

/** Whether a_0^r is formed exactly (a whole r up to the limit, a whole number of halves for a positive start, an exact
 *  dyadic root raised so), rather than as a pair whose rounding near a tie is not certain. */
export function startPowerIsExact(a0: number, r: number): boolean {
  if (isWholeWithinLimit(r) || (isWholeWithinLimit(2 * r) && a0 > 0)) return true;
  return Number.isFinite(a0) && a0 !== 0 && exactRootPower(dyadicOf(a0), r) !== null;
}

/** a_0^r: exact for a whole r up to the limit and for a dyadic root of the start raised to such a power, else
 *  e^(r·ln |a_0|) from pairs, with a whole r's sign. */
function powerOfStart(start: Dyadic, a0: number, r: number): Quotient {
  if (isWholeWithinLimit(r)) return wholePower(start, r);
  const rooted = exactRootPower(start, r);
  if (rooted !== null) return rooted;
  const magnitude = expPair(exponentPair(r, logPair(a0)));
  const negative = a0 < 0 && Number.isInteger(r) && r % 2 !== 0;
  return { numerator: negative ? { integer: -magnitude.integer, power: magnitude.power } : magnitude, denominator: ONE };
}

/** N_k = Σ_j (r·j + j − k)·a_j·((k−1)!/(k−j)!)·a_0^{j−1}·N_{k−j}, from N_0 = 1. */
export function numeratorsOf(terms: readonly Dyadic[], exponent: Dyadic, factorials: readonly bigint[], startPowers: readonly Dyadic[]): Dyadic[] {
  const numeratorAt = (numerators: readonly Dyadic[], k: number): Dyadic =>
    Array.from({ length: k }, (_, i) => i + 1).reduce((total, j) => {
      const term = terms[j] ?? ZERO;
      if (term.integer === 0n) return total;
      const weight = plus(times(exponent, whole(j)), whole(j - k));
      const falling = whole((factorials[k - 1] ?? 1n) / (factorials[k - j] ?? 1n));
      return plus(total, times(times(times(weight, term), times(falling, startPowers[j - 1] ?? ONE)), numerators[k - j] ?? ZERO));
    }, ZERO);
  return built(terms.length, ONE, numeratorAt);
}

/** a^r's coefficients p_0 · N_k / (k!·a_0^k), for a_0 ≠ 0 with a finite, nonzero a_0^r, and every coefficient and r
 *  finite. For a positive a_0 and 2r a whole number up to the limit, p_0·N_k/(k!·a_0^k) is rounded as the root of its
 *  square, exactly, so a tie is one. */
export function exactPowerSeries(a: readonly number[], r: number): number[] {
  const terms = a.map(dyadicOf);
  const start = terms[0] ?? ONE;
  const factorials = factorialsUpTo(a.length);
  const startPowers = powersOf(start, a.length);
  const numerators = numeratorsOf(terms, dyadicOf(r), factorials, startPowers);
  const denominatorAt = (k: number): Dyadic => times(whole(factorials[k] ?? 1n), startPowers[k] ?? ONE);
  if (!isWholeWithinLimit(r) && isWholeWithinLimit(2 * r) && start.integer > 0n) {
    const square = powerOfStart(start, a[0] ?? 1, 2 * r);
    return numerators.map((numerator, k) =>
      nearestSignedRoot(numerator, { numerator: square.numerator, denominator: times(square.denominator, raised(denominatorAt(k), 2)) }),
    );
  }
  const first = powerOfStart(start, a[0] ?? 1, r);
  return numerators.map((numerator, k) => nearest(times(first.numerator, numerator), times(first.denominator, denominatorAt(k))));
}

// Past this a start's power of two is beyond any scaled value the bounded routes carry.
const LARGEST_EXACT_START_POWER = 2 ** 20;

/** 2^(e·r) for a power-of-two start 2^e where e·r is whole and within the carried powers; null otherwise. */
function powerOfTwoPower(start: Dyadic, r: number): Quotient | null {
  const exponent = dyadicOf(r);
  if (start.integer !== 1n) return null;
  const product = BigInt(start.power) * exponent.integer;
  const divisor = exponent.power < 0 ? 1n << BigInt(-exponent.power) : 1n;
  if (product % divisor !== 0n) return null;
  const power = Number(exponent.power < 0 ? product / divisor : product << BigInt(exponent.power));
  return Math.abs(power) < LARGEST_EXACT_START_POWER ? { numerator: { integer: 1n, power }, denominator: ONE } : null;
}

/** A coefficient as nearest·2^power, nearest the double nearest to its scaled value, in [1, 2) in size (or 0); exact
 *  where nearest·2^power is the coefficient itself. */
export interface ScaledCoefficient {
  readonly nearest: number;
  readonly power: number;
  readonly exact: boolean;
}

const EXACT_ZERO: ScaledCoefficient = { nearest: 0, power: 0, exact: true };
const MINUS_ONE = whole(-1);
const isZeroDifference = (a: Dyadic, b: Dyadic): boolean => plus(a, times(MINUS_ONE, b)).integer === 0n;
const sizeOf = (value: Dyadic): number => bitLength(value.integer) + value.power;
const shifted = (value: Dyadic, power: number): Dyadic => ({ integer: value.integer, power: value.power - power });

/** A rounded value near 1 moved into [1, 2) by a power of two, which keeps it the nearest double at its new size. */
function normalised(nearestValue: number, power: number, exact: boolean): ScaledCoefficient {
  const exponent = sizeOf(dyadicOf(nearestValue)) - 1;
  return { nearest: nearestValue / 2 ** exponent, power: power + exponent, exact };
}

/** numerator / denominator, rounded once at its own scale. */
function scaledQuotient(numerator: Dyadic, denominator: Dyadic): ScaledCoefficient {
  if (numerator.integer === 0n) return EXACT_ZERO;
  const power = sizeOf(numerator) - sizeOf(denominator);
  const nearestValue = nearest(shifted(numerator, power), denominator);
  return normalised(nearestValue, power, isZeroDifference(times(dyadicOf(nearestValue), denominator), shifted(numerator, power)));
}

/** sign(s)·√(s²·numerator / denominator), rounded once at its own scale. */
function scaledRoot(s: Dyadic, square: Quotient): ScaledCoefficient {
  if (s.integer === 0n) return EXACT_ZERO;
  const power = Math.floor((2 * sizeOf(s) + sizeOf(square.numerator) - sizeOf(square.denominator)) / 2);
  const scaledS = shifted(s, power);
  const nearestValue = nearestSignedRoot(scaledS, square);
  const nearestSquare = raised(dyadicOf(nearestValue), 2);
  return normalised(nearestValue, power, isZeroDifference(times(nearestSquare, square.denominator), times(raised(scaledS, 2), square.numerator)));
}

/** a^r's coefficients from exact rationals, each rounded once, for a positive a_0 whose power is an exact quotient (a
 *  power of two to a whole power, a whole r up to the limit, an exact dyadic root raised so) or whose square is one
 *  (2r whole); null elsewhere. */
export function certifiedPowerSeries(a: readonly number[], r: number): (ScaledCoefficient | null)[] {
  const terms = a.map(dyadicOf);
  const start = terms[0] ?? ONE;
  if (!a.every(Number.isFinite) || !Number.isFinite(r) || start.integer <= 0n) return a.map(() => null);
  const first = powerOfTwoPower(start, r) ?? (isWholeWithinLimit(r) ? wholePower(start, r) : exactRootPower(start, r));
  const square = first === null && isWholeWithinLimit(2 * r) ? wholePower(start, 2 * r) : null;
  if (first === null && square === null) return a.map(() => null);
  const factorials = factorialsUpTo(a.length);
  const startPowers = powersOf(start, a.length);
  const denominatorAt = (k: number): Dyadic => times(whole(factorials[k] ?? 1n), startPowers[k] ?? ONE);
  return numeratorsOf(terms, dyadicOf(r), factorials, startPowers).map((numerator, k) =>
    first !== null
      ? scaledQuotient(times(first.numerator, numerator), times(first.denominator, denominatorAt(k)))
      : scaledRoot(numerator, { numerator: square?.numerator ?? ONE, denominator: times(square?.denominator ?? ONE, raised(denominatorAt(k), 2)) }),
  );
}
