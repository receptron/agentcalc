/**
 * The standard normal CDF in logs, as scipy.special's log_ndtr and ndtri_exp: log Φ(x) keeps its digits
 * far into the lower tail, where Φ itself underflows, and its inverse answers x from log Φ(x).
 */

import { normalCdf, normalQuantileOn } from "./distribution-math";

type NormalCdf = (z: number) => number;

/** Above this, log Φ(x) is −Φ(−x) to the last digit. */
const UPPER_CUT = 6;
/** Below this, log Φ(x) is the asymptotic series. */
const LOWER_CUT = -20;
/** Below this log Φ, ndtri_exp leaves Φ's own inverse for the tail. */
const TAIL_LOG = -2;
const LOG_SQRT_2PI = 0.5 * Math.log(2 * Math.PI);
const MAX_TERMS = 200;
const MAX_NEWTON = 100;
const SETTLED = 4 * Number.EPSILON;

/** 1 − 1/x² + 3/x⁴ − 15/x⁶ + …, summed until a term no longer moves it, as scipy sums it. */
function tailSeries(x: number): number {
  const inverseSquare = 1 / (x * x);
  const state = { total: 1, previous: 0, sign: 1, numerator: 1, factor: 1 };
  for (let i = 1; i <= MAX_TERMS && Math.abs(state.previous - state.total) > Number.EPSILON; i += 1) {
    state.previous = state.total;
    state.sign = -state.sign;
    state.factor *= inverseSquare;
    state.numerator *= 2 * i - 1;
    state.total += state.sign * state.numerator * state.factor;
  }
  return state.total;
}

/** log Φ(x), scipy's log_ndtr, with Φ from `cdf`. */
export function logNormalCdfOn(x: number, cdf: NormalCdf): number {
  if (x > UPPER_CUT) return -cdf(-x);
  if (x > LOWER_CUT) return Math.log(cdf(x));
  return -0.5 * x * x - Math.log(-x) - LOG_SQRT_2PI + Math.log(tailSeries(x));
}

/** The x with log Φ(x) = y deep in the lower tail, by Newton's method on log Φ (concave, so it settles). */
function tailQuantile(y: number, cdf: NormalCdf): number {
  const state = { x: -Math.sqrt(-2 * y) };
  for (let step = 0; step < MAX_NEWTON; step += 1) {
    const logCdf = logNormalCdfOn(state.x, cdf);
    const next = state.x - (logCdf - y) / Math.exp(-0.5 * state.x * state.x - LOG_SQRT_2PI - logCdf);
    const settled = Math.abs(next - state.x) <= SETTLED * Math.abs(next);
    state.x = next;
    if (settled) break;
  }
  return state.x;
}

/** The x with log Φ(x) = y, scipy's ndtri_exp, with Φ from `cdf`; −∞ at y = −∞. */
export function normalQuantileOfLogOn(y: number, cdf: NormalCdf): number {
  if (y === -Infinity) return -Infinity;
  if (y < TAIL_LOG) return tailQuantile(y, cdf);
  if (y > Math.log1p(-Math.exp(TAIL_LOG))) return -normalQuantileOn(-Math.expm1(y), cdf);
  return normalQuantileOn(Math.exp(y), cdf);
}

/** log Φ(x), scipy's log_ndtr. */
export const logNormalCdf = (x: number): number => logNormalCdfOn(x, normalCdf);

/** The x with log Φ(x) = y, scipy's ndtri_exp; −∞ at y = −∞. */
export const normalQuantileOfLog = (y: number): number => normalQuantileOfLogOn(y, normalCdf);
