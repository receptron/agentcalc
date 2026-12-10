/**
 * One term of the binomial distribution, C(n, x) pˣ qⁿ⁻ˣ, by Loader's saddle-point method (as in
 * R's dbinom_raw). Writing it as ln Γ(n + 1) − ln Γ(x + 1) − ln Γ(n − x + 1) plus the powers
 * subtracts numbers near n ln n, so past about a million trials the digits cancel away, and past
 * about 1e305 the logs overflow to Infinity − Infinity. Here every part is small: the Stirling
 * remainders and the deviances bd0, which stay near the answer's own size.
 */

import { logGamma, stirlingCorrection } from "./special-functions";

const LN_SQRT_2PI = 0.5 * Math.log(2 * Math.PI);
const LN_2PI = Math.log(2 * Math.PI);
// The remainder at 0, 1, …, 15, from Decimal at 60 digits: ln n! − (n + ½) ln n + n − ln √(2π).
// Computed from ln Γ instead, these small values would carry its rounding (the terms of n = 10,
// p = ½ would no longer add up to 1); past them the Stirling series holds.
const WHOLE_REMAINDERS = [
  0.0, 0.08106146679532726, 0.0413406959554093, 0.02767792568499834, 0.020790672103765093, 0.016644691189821193, 0.013876128823070748, 0.01189670994589177,
  0.010411265261972096, 0.009255462182712733, 0.00833056343336287, 0.007573675487951841, 0.00694284010720953, 0.006408994188004207, 0.0059513701127588475,
  0.005554733551962801,
];
const SERIES_FROM = WHOLE_REMAINDERS.length;
// bd0 sums its series while x and np are this close, relative to their sum; past it the closed form keeps its digits.
const NEAR_RATIO = 0.1;
const MAX_SERIES_TERMS = 1000;
// Below this, n ln(1 − leave) loses the digits of a small leave; the deviance keeps them.
const SMALL_LEAVE = 0.1;

/** ln n! − (Stirling's formula for it): ln Γ(n + 1) − (n + ½) ln n + n − ln √(2π). */
function stirlingRemainder(n: number): number {
  if (n >= SERIES_FROM) return stirlingCorrection(n);
  return WHOLE_REMAINDERS[n] ?? logGamma(n + 1) - (n + 0.5) * Math.log(n) + n - LN_SQRT_2PI;
}

/** The series for bd0 once x and np are close: Σ 2x v^(2j+1) / (2j + 1), v = (x − np) / (x + np). */
function nearDeviance(x: number, np: number): number {
  // Halves first, so x + np cannot overflow for trials near the largest double.
  const v = (x - np) / 2 / (x / 2 + np / 2);
  const state = { sum: (x - np) * v, term: x * (2 * v) };
  for (let j = 1; j < MAX_SERIES_TERMS; j += 1) {
    state.term *= v * v;
    const next = state.sum + state.term / (2 * j + 1);
    if (next === state.sum) return next;
    state.sum = next;
  }
  return state.sum;
}

/** bd0(x, np) = x ln(x / np) + np − x, the deviance of x from the mean np, without the
 *  cancellation of its closed form when x is close to np. */
export function deviance(x: number, np: number): number {
  if (Math.abs(x - np) < 2 * NEAR_RATIO * (x / 2 + np / 2)) return nearDeviance(x, np);
  const ratio = x / np;
  // A mean near the smallest double makes the ratio overflow; only then are the logs taken apart.
  const logRatio = Number.isFinite(ratio) && ratio > 0 ? Math.log(ratio) : Math.log(x) - Math.log(np);
  return x * logRatio + np - x;
}

/** ln(stayⁿ), every one of n draws landing on the side with probability `stay` (`leave` the other). */
const edgeLog = (n: number, stay: number, leave: number): number => (leave < SMALL_LEAVE ? -deviance(n, n * stay) - n * leave : n * Math.log(stay));

/** ln(C(n, x) pˣ qⁿ⁻ˣ) for 0 ≤ x ≤ n, with q = 1 − p given by the caller; −Infinity for a term of 0. */
export function binomialLogTerm(x: number, n: number, p: number, q: number): number {
  if (p === 0) return x === 0 ? 0 : -Infinity;
  if (q === 0) return x === n ? 0 : -Infinity;
  if (x < 0 || x > n) return -Infinity;
  if (x === 0) return n === 0 ? 0 : edgeLog(n, q, p);
  if (x === n) return edgeLog(n, p, q);
  const remainders = stirlingRemainder(n) - stirlingRemainder(x) - stirlingRemainder(n - x);
  const logTerm = remainders - deviance(x, n * p) - deviance(n - x, n * q);
  const logSpread = LN_2PI + Math.log(x) + Math.log1p(-x / n);
  return logTerm - 0.5 * logSpread;
}

/** C(n, x) pˣ qⁿ⁻ˣ for 0 ≤ x ≤ n, with q = 1 − p given by the caller. */
export const binomialTerm = (x: number, n: number, p: number, q: number): number => Math.exp(binomialLogTerm(x, n, p, q));

/** The same term for x successes and `rest` failures whose total n = x + rest is past the largest
 *  double, or does not hold both counts exactly. The deviance is linear in both its arguments, so it is taken at half the counts, where
 *  n p and n q still fit, and doubled; ln(rest / n) comes from the halves too. Both counts ≥ 1. */
export function binomialTermOfSides(x: number, rest: number, p: number, q: number): number {
  const [halfX, halfRest] = [x / 2, rest / 2];
  const logTotal = Math.log(halfX + halfRest) + Math.LN2;
  const remainders = stirlingRemainder(x + rest) - stirlingRemainder(x) - stirlingRemainder(rest);
  const deviances = 2 * (deviance(halfX, (halfX + halfRest) * p) + deviance(halfRest, (halfX + halfRest) * q));
  const logSpread = LN_2PI + Math.log(x) + Math.log(rest) - logTotal;
  return Math.exp(remainders - deviances - 0.5 * logSpread);
}

/** ln(e^(−mean) meanˣ / x!) by the same saddle point, for x ≥ 0 and mean > 0: without the cancellation
 *  of x ln(mean) − mean − ln x! when x and the mean are far from 1. */
export function poissonLogTerm(x: number, mean: number): number {
  if (x === 0) return -mean;
  return -stirlingRemainder(x) - deviance(x, mean) - LN_SQRT_2PI - 0.5 * Math.log(x);
}

/** e^(−mean) meanˣ / x!, the Poisson term, by the same saddle point (R's dpois_raw). */
export function poissonTerm(x: number, mean: number): number {
  if (mean === 0) return x === 0 ? 1 : 0;
  if (x === 0) return Math.exp(-mean);
  if (mean < x * Number.MIN_VALUE) return Math.exp(-mean + x * Math.log(mean) - logGamma(x + 1));
  // √(2π) √x rather than √(2πx), which overflows for x near the largest double.
  return Math.exp(-stirlingRemainder(x) - deviance(x, mean)) / (Math.sqrt(2 * Math.PI) * Math.sqrt(x));
}
