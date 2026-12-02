/**
 * Bessel functions of integer order, J, Y, I and K, to the last few digits. Pure.
 *
 * J comes from Miller's backward recurrence normalised by 1 = J0 + 2(J2 + J4 + …), or for a large x
 * from Hankel's expansion and the upward recurrence. Y0 and Y1 come from Neumann's expansions over
 * those J values (or Hankel's), then Y climbs upward, which is stable for it. I is its power series,
 * whose terms are all positive. K0 and K1 come from their series (small x) or Steed's continued
 * fraction, then K climbs upward, scaled by e^x so a large x does not underflow on the way.
 */

import { logGamma } from "./special-functions";
import { normalised, plainValue, scaledExpOfNegative, type ScaledNumber } from "./scaledNumber";

const EULER_GAMMA = 0.5772156649015329;
const TWO_OVER_PI = 2 / Math.PI;
// From here Hankel's expansion of J0, J1, Y0 and Y1 reaches full precision before its terms grow.
const HANKEL_FROM = 25;
// Miller's recurrence starts this far past the larger of n and x, plus a margin growing as √(that).
const MILLER_MARGIN = 30;
const MILLER_MARGIN_PER_ROOT = 8;
// The longest backward recurrence or series taken; past it the answer is not attempted.
const MAX_STEPS = 200_000;
// Backward values are scaled down by this factor whenever one passes it, so none overflows.
const RESCALE_ABOVE = 1e250;
// K0 and K1 come from their series up to this x and from Steed's continued fraction above it.
const K_SERIES_UP_TO = 2;
const EPSILON = Number.EPSILON;

/** n, x as the functions take them, with `null` for an answer not attempted (too many steps). */
export type BesselValue = number | null;

/** The even start of Miller's recurrence for J_k(x), k ≤ n. */
function millerStart(n: number, x: number): number {
  const reach = Math.max(n, Math.ceil(x));
  const start = reach + MILLER_MARGIN + Math.ceil(MILLER_MARGIN_PER_ROOT * Math.sqrt(reach));
  return start + (start % 2);
}

// The backward recurrence starts from this value, small enough to leave room for growth.
const MILLER_SEED = 1e-300;

interface MillerState {
  readonly values: number[];
  // How many times the values had been scaled down when each was stored.
  readonly scalings: number[];
  scaledDown: number;
  next: number;
  current: number;
  evenSum: number;
}

/** One step down: J_{k−1} from J_k and J_{k+1}. When it grows past RESCALE_ABOVE the running values
 *  are scaled down and the count noted, so stored values are put right once, at the end. */
function millerStep(state: MillerState, k: number, x: number): void {
  const lower = ((2 * k) / x) * state.current - state.next;
  [state.next, state.current] = [state.current, lower];
  if (Math.abs(lower) > RESCALE_ABOVE) {
    state.next /= RESCALE_ABOVE;
    state.current /= RESCALE_ABOVE;
    state.evenSum /= RESCALE_ABOVE;
    state.scaledDown += 1;
  }
  state.values[k - 1] = state.current;
  state.scalings[k - 1] = state.scaledDown;
  if (k - 1 > 0 && (k - 1) % 2 === 0) state.evenSum += state.current;
}

/** A stored value at the final scale: scaled down by the scalings that came after it. */
const atFinalScale = (value: number, scalings: number, finalScalings: number): number =>
  finalScalings === scalings ? value : value * RESCALE_ABOVE ** (scalings - finalScalings);

/** J_0(x) … J_start(x) for x > 0 by Miller's recurrence, or null when it would take too many steps. */
function millerValues(n: number, x: number): number[] | null {
  const start = millerStart(n, x);
  if (start > MAX_STEPS) return null;
  const values = Array.from({ length: start + 1 }, () => 0);
  values[start] = MILLER_SEED;
  const scalings = Array.from({ length: start + 1 }, () => 0);
  const state: MillerState = { values, scalings, scaledDown: 0, next: 0, current: MILLER_SEED, evenSum: 0 };
  for (let k = start; k > 0; k -= 1) millerStep(state, k, x);
  const norm = (values[0] ?? 0) + 2 * state.evenSum;
  return values.map((value, index) => atFinalScale(value, scalings[index] ?? 0, state.scaledDown) / norm);
}

/** Hankel's P and Q for order `order` at x ≥ HANKEL_FROM, summed until the terms stop shrinking. */
function hankelParts(order: number, x: number): { p: number; q: number } {
  const mu = 4 * order * order;
  const parts = { p: 1, q: 0 };
  let term = 1;
  for (let k = 1; k < MAX_STEPS; k += 1) {
    const next = (term * (mu - (2 * k - 1) ** 2)) / (k * 8 * x);
    if (Math.abs(next) >= Math.abs(term) || Math.abs(next) < EPSILON * EPSILON) break;
    term = next;
    const sign = Math.floor(k / 2) % 2 === 0 ? 1 : -1;
    if (k % 2 === 0) parts.p += sign * term;
    else parts.q += sign * term;
  }
  return parts;
}

/** J and Y of order 0 or 1 at x ≥ HANKEL_FROM. The phase x − (2·order + 1)π/4 is never formed:
 *  cos and sin of x itself are combined, so a large x keeps its digits. */
function hankel(order: 0 | 1, x: number): { j: number; y: number } {
  const { p, q } = hankelParts(order, x);
  const [cos, sin] = [Math.cos(x), Math.sin(x)];
  const cosPhase = order === 0 ? (cos + sin) / Math.SQRT2 : (sin - cos) / Math.SQRT2;
  const sinPhase = order === 0 ? (sin - cos) / Math.SQRT2 : -(sin + cos) / Math.SQRT2;
  const scale = Math.sqrt(TWO_OVER_PI / x);
  return { j: scale * (p * cosPhase - q * sinPhase), y: scale * (p * sinPhase + q * cosPhase) };
}

/** J_n(x) for x > 0 at a large x and n below it: J0 and J1 from Hankel, then the upward recurrence. */
function jByUpwardRecurrence(n: number, x: number): number {
  let [previous, current] = [hankel(0, x).j, hankel(1, x).j];
  if (n === 0) return previous;
  for (let k = 1; k < n; k += 1) [previous, current] = [current, ((2 * k) / x) * current - previous];
  return current;
}

// Below this x, J and Y come from their power series, whose terms shrink from the first: Miller's
// recurrence there multiplies by 2k/x at each step, which for a tiny x overflows in one.
const SERIES_BELOW = 1;

// x / 2 is exact from twice the smallest normal number up; below it, halving a subnormal rounds
// (the smallest to 0), so ln(x / 2) is taken as ln x − ln 2 there.
const EXACT_HALVING_FROM = 2 ** -1021;

/** ln(x / 2) for x > 0, finite even at the smallest subnormal x. */
const logOfHalf = (x: number): number => (x >= EXACT_HALVING_FROM ? Math.log(x / 2) : Math.log(x) - Math.LN2);

// ln of the smallest positive number: a value whose logarithm is below this is 0.
const LOG_SMALLEST = Math.log(Number.MIN_VALUE);

/** Whether J_n(x) is below the smallest number: past x, J_n(x) < (x/2)^n / n!. */
const underflowsJ = (n: number, x: number): boolean => n > x && n * logOfHalf(x) - logGamma(n + 1) < LOG_SMALLEST;

/** J_n(x) for x > 0. */
function besselJOfPositive(n: number, x: number): BesselValue {
  if (underflowsJ(n, x)) return 0;
  if (n > MAX_STEPS) return null;
  if (x < SERIES_BELOW) return powerSeries(x, n, -1);
  if (x >= HANKEL_FROM && n < x / 2) return jByUpwardRecurrence(n, x);
  const values = millerValues(n, x);
  if (values !== null) return values[n] ?? 0;
  return n < x ? jByUpwardRecurrence(n, x) : null;
}

const oddPower = (n: number): number => (n % 2 === 0 ? 1 : -1);

/** BESSELJ: J_n(x) for n ≥ 0; J_n(−x) = (−1)^n J_n(x). */
export function besselJ(x: number, n: number): BesselValue {
  if (x === 0) return n === 0 ? 1 : 0;
  const value = besselJOfPositive(n, Math.abs(x));
  return value === null || x > 0 ? value : oddPower(n) * value;
}

/** Y0 and Y1 at 0 < x < HANKEL_FROM, from Neumann's expansions over the J values:
 *  Y0 = (2/π)(ln(x/2) + γ) J0 − (4/π) Σ (−1)^k J_2k / k,
 *  Y1 = −2 J0 / (πx) + (2/π)(ln(x/2) + γ − 1) J1 − (2/π) Σ (−1)^k (2k + 1) J_2k+1 / (k(k + 1)). */
function neumannY01(x: number): { y0: number; y1: number } {
  const values = millerValues(1, x) ?? [];
  const logTerm = logOfHalf(x) + EULER_GAMMA;
  const sums = values.reduce(
    (acc, value, index) => {
      if (index < 2) return acc;
      const k = Math.floor(index / 2);
      const sign = k % 2 === 0 ? 1 : -1;
      if (index % 2 === 0) acc.even += (sign * value) / k;
      else acc.odd += (sign * (2 * k + 1) * value) / (k * (k + 1));
      return acc;
    },
    { even: 0, odd: 0 },
  );
  const [j0, j1] = [values[0] ?? 0, values[1] ?? 0];
  const y0 = TWO_OVER_PI * logTerm * j0 - 2 * TWO_OVER_PI * sums.even;
  const y1 = -(TWO_OVER_PI * j0) / x + TWO_OVER_PI * (logTerm - 1) * j1 - TWO_OVER_PI * sums.odd;
  return { y0, y1 };
}

/** The n-th of a sequence from its 0th and 1st by `step(k, current, previous)` = the (k+1)-th. */
function climb(n: number, first: number, second: number, step: (k: number, current: number, previous: number) => number): number {
  if (n === 0) return first;
  let [previous, current] = [first, second];
  for (let k = 1; k < n && Number.isFinite(current); k += 1) [previous, current] = [current, step(k, current, previous)];
  return current;
}

/** Y0 and Y1 for 0 < x < SERIES_BELOW from their series, which are K's with alternating signs:
 *  Y0 = (2/π)(ln(x/2) + γ) J0 − (2/π) Σ_{k≥1} (−1)^k H_k (x²/4)^k / (k!)²,
 *  Y1 = −2/(πx) + (2/π) ln(x/2) J1 − (x/2π) Σ_{k≥0} (−1)^k (ψ(k+1) + ψ(k+2)) (x²/4)^k / (k!(k+1)!). */
function seriesY01(x: number): { y0: number; y1: number } {
  const sums = kSeriesSums(-(x * x) / 4);
  const logHalf = logOfHalf(x);
  const y0 = TWO_OVER_PI * (logHalf + EULER_GAMMA) * (powerSeries(x, 0, -1) ?? 0) - TWO_OVER_PI * sums.k0;
  const y1 = -TWO_OVER_PI / x + TWO_OVER_PI * logHalf * (powerSeries(x, 1, -1) ?? 0) - (x / (2 * Math.PI)) * sums.k1;
  return { y0, y1 };
}

/** Y0 and Y1 at x > 0, by the method that keeps their digits there. */
function startingY01(x: number): { y0: number; y1: number } {
  if (x < SERIES_BELOW) return seriesY01(x);
  return x >= HANKEL_FROM ? { y0: hankel(0, x).y, y1: hankel(1, x).y } : neumannY01(x);
}

/** BESSELY: Y_n(x) for x > 0 and n ≥ 0, climbing upward from Y0 and Y1. */
export function besselY(x: number, n: number): BesselValue {
  if (n > MAX_STEPS) return null;
  const start = startingY01(x);
  return climb(n, start.y0, start.y1, (k, current, previous) => ((2 * k) / x) * current - previous);
}

/** (x/2)^n / n! as a scaled number: n factors multiplied in turn, so it neither overflows nor
 *  underflows before the answer does, and no logarithm costs it digits. */
function firstITerm(half: number, n: number): ScaledNumber {
  let scaled: ScaledNumber = { mantissa: 1, exponent: 0 };
  for (let k = 1; k <= n; k += 1) scaled = normalised({ mantissa: (scaled.mantissa * half) / k, exponent: scaled.exponent });
  return scaled;
}

/** Σ_k (x/2)^(2k) n! / (k!(n+k)!), the I series divided by its first term; null past MAX_STEPS. */
function seriesRatio(half: number, n: number, sign: 1 | -1): number | null {
  const step = sign * half * half;
  let [term, sum] = [1, 1];
  for (let k = 1; Math.abs(term) > Math.abs(sum) * EPSILON; k += 1) {
    if (k > MAX_STEPS) return null;
    term *= step / (k * (n + k));
    sum += term;
  }
  return sum;
}

/** Whether the series is below the smallest number: it is at most (x/2)^n / n! · e^((x/2)² / (n+1)). */
const seriesUnderflows = (half: number, n: number): boolean => n > 0 && n * Math.log(half) - logGamma(n + 1) + (half * half) / (n + 1) < LOG_SMALLEST;

/** Σ sign^k (x/2)^(2k+n) / (k!(n+k)!): I_n(x) with sign +1, J_n(x) with sign −1, for x ≠ 0 and
 *  odd in x for an odd n. */
function powerSeries(x: number, n: number, sign: 1 | -1): BesselValue {
  const half = Math.abs(x) / 2;
  if (seriesUnderflows(half, n)) return 0;
  if (n > MAX_STEPS) return null;
  const ratio = seriesRatio(half, n, sign);
  if (ratio === null) return null;
  const first = firstITerm(half, n);
  const sum = normalised({ mantissa: ratio, exponent: 0 });
  const value = plainValue({ mantissa: first.mantissa * sum.mantissa, exponent: first.exponent + sum.exponent });
  return x > 0 ? value : oddPower(n) * value;
}

/** BESSELI: I_n(x) for n ≥ 0 by its power series, all of whose terms are positive. */
export const besselI = (x: number, n: number): BesselValue => (x === 0 ? Number(n === 0) : powerSeries(x, n, 1));

/** e^x K0(x) and e^x K1(x) for 0 < x ≤ K_SERIES_UP_TO, from their series:
 *  K0 = −(ln(x/2) + γ) I0 + Σ_{k≥1} H_k (x²/4)^k / (k!)²,
 *  K1 = 1/x + ln(x/2) I1 − (x/4) Σ_{k≥0} (ψ(k+1) + ψ(k+2)) (x²/4)^k / (k!(k+1)!). */
function seriesK01(x: number): { k0: number; k1: number } {
  const sums = kSeriesSums((x * x) / 4);
  const logHalf = logOfHalf(x);
  const k0 = -(logHalf + EULER_GAMMA) * (besselI(x, 0) ?? 0) + sums.k0;
  const k1 = 1 / x + logHalf * (besselI(x, 1) ?? 0) - (x / 4) * sums.k1;
  return { k0: k0 * Math.exp(x), k1: k1 * Math.exp(x) };
}

/** The two sums in K0's and K1's series at x²/4 = `quarterSquare`. */
function kSeriesSums(quarterSquare: number): { k0: number; k1: number } {
  const state = { power: 1, harmonic: 0, psi: -EULER_GAMMA, k0: 0, k1: 0 };
  for (let k = 0; k < MAX_STEPS; k += 1) {
    const psiNext = state.psi + 1 / (k + 1);
    const k1Term = ((state.psi + psiNext) * state.power) / (k + 1);
    state.k1 += k1Term;
    state.k0 += state.harmonic * state.power;
    state.power *= quarterSquare / ((k + 1) * (k + 1));
    state.harmonic += 1 / (k + 1);
    state.psi = psiNext;
    if (k > 0 && Math.abs(k1Term) < EPSILON * Math.abs(state.k1)) break;
  }
  return state;
}

interface SteedState {
  a: number;
  b: number;
  c: number;
  d: number;
  h: number;
  delh: number;
  q: number;
  q1: number;
  q2: number;
  s: number;
}

/** One step of Steed's continued fraction; whether it has converged. */
function steedStep(state: SteedState, i: number): boolean {
  state.a -= 2 * i;
  state.c = (-state.a * state.c) / (i + 1);
  const qNext = (state.q1 - state.b * state.q2) / state.a;
  [state.q1, state.q2] = [state.q2, qNext];
  state.q += state.c * qNext;
  state.b += 2;
  state.d = 1 / (state.b + state.a * state.d);
  state.delh = (state.b * state.d - 1) * state.delh;
  state.h += state.delh;
  const change = state.q * state.delh;
  state.s += change;
  return Math.abs(change / state.s) < EPSILON;
}

// Steed's fraction at order 0 starts from a1 = ¼ − order² (Numerical Recipes' CF2).
const STEED_A1 = 0.25;

/** e^x K0(x) and e^x K1(x) for x > K_SERIES_UP_TO, by Steed's continued fraction (Numerical
 *  Recipes' CF2 at order 0). */
function fractionK01(x: number): { k0: number; k1: number } {
  const b = 2 * (1 + x);
  const state: SteedState = { a: -STEED_A1, b, c: STEED_A1, d: 1 / b, h: 1 / b, delh: 1 / b, q: STEED_A1, q1: 0, q2: 1, s: 1 + STEED_A1 / b };
  for (let i = 1; i < MAX_STEPS && !steedStep(state, i); i += 1);
  const k0 = Math.sqrt(Math.PI / (2 * x)) / state.s;
  return { k0, k1: (k0 * (x + 0.5 - STEED_A1 * state.h)) / x };
}

// Upward K values are scaled down by 2^K_RESCALE_POWER whenever one passes it.
const K_RESCALE_POWER = 500;
const K_RESCALE = 2 ** K_RESCALE_POWER;

/** e^x K_n(x) as a scaled number, climbing upward from e^x K0 and e^x K1. */
function scaledK(n: number, x: number, start: { k0: number; k1: number }): ScaledNumber {
  if (n === 0) return { mantissa: start.k0, exponent: 0 };
  let [previous, current, exponent] = [start.k0, start.k1, 0];
  for (let k = 1; k < n; k += 1) {
    [previous, current] = [current, previous + ((2 * k) / x) * current];
    if (current > K_RESCALE) [previous, current, exponent] = [previous / K_RESCALE, current / K_RESCALE, exponent + K_RESCALE_POWER];
  }
  return { mantissa: current, exponent };
}

/** BESSELK: K_n(x) for x > 0 and n ≥ 0: e^x K_n(x) climbed upward, then times e^(−x). */
export function besselK(x: number, n: number): BesselValue {
  if (n > MAX_STEPS) return null;
  const decay = scaledExpOfNegative(x);
  if (decay.mantissa === 0) return 0;
  const scaled = scaledK(n, x, x <= K_SERIES_UP_TO ? seriesK01(x) : fractionK01(x));
  return plainValue({ mantissa: scaled.mantissa * decay.mantissa, exponent: scaled.exponent + decay.exponent });
}
