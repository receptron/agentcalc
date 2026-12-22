/**
 * The coefficients of a^r worked exactly from the doubles given: p_k = p_0 · R_k with R_0 = 1 and
 * R_k = (1/(k·a_0)) Σ_{j=1}^{k} (r·j + j − k)·a_j·R_{k−j}. Every double is a whole number times a power of two, so
 * R_k = N_k / (k!·a_0^k) with N_k a sum of such products, and p_k is rounded once. p_0 = a_0^r is exact for a whole r
 * up to WHOLE_POWER_LIMIT, and otherwise carried as a double-double, so p_k is correctly rounded but within that
 * pair's error of a tie. Pure.
 */

import { ddAdd, ddMultiply, ddNegate, ddOf, type DoubleDouble } from "./double-double-math";
import { ddExp, ddLog, ddTimesPowerOfTwo, LN2_PAIR } from "./double-double-log-math";
import { nearestOf, unitsOf, UNIT_EXPONENT } from "./exactRational";
import { timesPowerOfTwo } from "./scaledNumber";

/** integer · 2^power. */
interface Dyadic {
  readonly integer: bigint;
  readonly power: number;
}

const ZERO: Dyadic = { integer: 0n, power: 0 };
const ONE: Dyadic = { integer: 1n, power: 0 };

const bitLength = (value: bigint): number => (value === 0n ? 0 : (value < 0n ? -value : value).toString(2).length);

/** A finite double with its trailing zero bits moved into the power, which keeps the products short. */
function dyadicOf(value: number): Dyadic {
  const units = unitsOf(value);
  if (units === 0n) return ZERO;
  const zeros = bitLength(units & -units) - 1;
  return { integer: units >> BigInt(zeros), power: zeros - UNIT_EXPONENT };
}

const whole = (value: number | bigint): Dyadic => ({ integer: BigInt(value), power: 0 });
const times = (a: Dyadic, b: Dyadic): Dyadic => ({ integer: a.integer * b.integer, power: a.power + b.power });

function plus(a: Dyadic, b: Dyadic): Dyadic {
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

/** The double nearest numerator / denominator. */
function nearest(numerator: Dyadic, denominator: Dyadic): number {
  const sign = denominator.integer < 0n ? -1n : 1n;
  const [top, bottom, shift] = [sign * numerator.integer, sign * denominator.integer, numerator.power - denominator.power];
  if (shift >= 0) return nearestOf({ numerator: top << BigInt(shift), denominator: bottom }, 0);
  return nearestOf({ numerator: top, denominator: bottom }, -shift);
}

// A whole power up to this is formed exactly: its integer then has at most this many times a double's digits.
const WHOLE_POWER_LIMIT = 1024;

const pairSum = (pair: DoubleDouble): Dyadic => plus(dyadicOf(pair.hi), dyadicOf(pair.lo));

/** ln |x| as a pair: x = m·2^e with m in [1, 2), so ddLog sees only m. */
function logPair(x: number): DoubleDouble {
  const exponent = Math.floor(Math.log2(Math.abs(x)));
  const mantissa = Math.abs(x) / 2 ** exponent;
  return ddAdd(ddMultiply(ddOf(exponent), LN2_PAIR), ddLog(ddOf(mantissa)));
}

/** e^t for a pair t, as e^(t − n·ln 2)·2^n: the reduced part is small, and 2^n moves only the power. */
function expPair(t: DoubleDouble): Dyadic {
  const turns = Math.round(t.hi / Math.LN2);
  const reduced = ddAdd(t, ddNegate(ddMultiply(ddOf(turns), LN2_PAIR)));
  const unit = ddMultiply(ddExp(reduced.hi), ddAdd(ddOf(1), ddOf(reduced.lo)));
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

/** numerator / denominator. */
interface Quotient {
  readonly numerator: Dyadic;
  readonly denominator: Dyadic;
}

const raised = (base: Dyadic, n: number): Dyadic => ({ integer: base.integer ** BigInt(n), power: base.power * n });

/** a_0^r: exact for a whole r up to the limit, else e^(r·ln |a_0|) from pairs, with a whole r's sign. */
function powerOfStart(start: Dyadic, a0: number, r: number): Quotient {
  if (Number.isInteger(r) && Math.abs(r) <= WHOLE_POWER_LIMIT) {
    const power = raised(start, Math.abs(r));
    return r >= 0 ? { numerator: power, denominator: ONE } : { numerator: ONE, denominator: power };
  }
  const magnitude = expPair(exponentPair(r, logPair(a0)));
  const negative = a0 < 0 && Number.isInteger(r) && r % 2 !== 0;
  return { numerator: negative ? { integer: -magnitude.integer, power: magnitude.power } : magnitude, denominator: ONE };
}

/** N_k = Σ_j (r·j + j − k)·a_j·((k−1)!/(k−j)!)·a_0^{j−1}·N_{k−j}, from N_0 = 1. */
function numeratorsOf(terms: readonly Dyadic[], exponent: Dyadic, factorials: readonly bigint[], startPowers: readonly Dyadic[]): Dyadic[] {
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

/** a^r's coefficients p_0 · N_k / (k!·a_0^k), for a_0 ≠ 0 with a finite, normal a_0^r, and every coefficient and r
 *  finite. */
export function exactPowerSeries(a: readonly number[], r: number): number[] {
  const terms = a.map(dyadicOf);
  const start = terms[0] ?? ONE;
  const factorials = built(a.length, 1n, (done, k) => last(done, 1n) * BigInt(k));
  const startPowers = built(a.length, ONE, (done) => times(last(done, ONE), start));
  const first = powerOfStart(start, a[0] ?? 1, r);
  return numeratorsOf(terms, dyadicOf(r), factorials, startPowers).map((numerator, k) =>
    nearest(times(first.numerator, numerator), times(first.denominator, times(whole(factorials[k] ?? 1n), startPowers[k] ?? ONE))),
  );
}
