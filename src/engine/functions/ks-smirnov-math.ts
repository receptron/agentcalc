/**
 * Smirnov's one-sided distribution, P(D⁺ₙ ≥ d), as scipy.special.smirnov (xsf's cephes/kolmogorov.h):
 * its closed forms near 0 and 1, then d · Σⱼ C(n, j) (1 − d − j/n)ⁿ⁻ʲ (d + j/n)ʲ⁻¹ over j below
 * n(1 − d). scipy adds the terms in double-double; here each term comes from logs in doubles, which
 * lands within a few parts in 10¹¹ of it.
 */

import { logGamma } from "./special-functions";

/** log 2⁻¹⁰⁷⁵, below the smallest subnormal double: past it the upper tail underflows (xsf's cephes MINLOG). */
const MIN_LOG = -7.451332191019412076235245305675398106812e2;
/** Above this many values scipy answers from an approximation rather than the series. */
const MAX_SERIES_N = 1_000_000;
/** scipy stops adding terms once what is left cannot move the sum by this share of an ulp. */
const TAIL_MARGIN = 4;
/** log C(n, j). */
const logChoose = (n: number, j: number): number => logGamma(n + 1) - logGamma(j + 1) - logGamma(n - j + 1);

/** The series' term j: C(n, j) (1 − d − j/n)ⁿ⁻ʲ (d + j/n)ʲ⁻¹. */
const seriesTerm = (n: number, d: number, j: number): number => Math.exp(logChoose(n, j) + (n - j) * Math.log((n - j) / n - d) + (j - 1) * Math.log(j / n + d));

/** d · Σ of the terms j = 0 … last, stopping once the remaining terms cannot reach the sum's last bit. */
function seriesSum(n: number, d: number, last: number): number {
  const state = { sum: 0 };
  for (let j = 0; j <= last; j += 1) {
    const term = seriesTerm(n, d, j);
    state.sum += term;
    if (term !== 0 && j !== last && TAIL_MARGIN * (last + 1 - j) * term < Number.EPSILON * state.sum) break;
    if (term === 0 && j > n / 2) break;
  }
  return Math.min(1, Math.max(0, d * state.sum));
}

/** scipy's approximation for very large n: e^(−(6nd + 1)² / 18n). */
const largeN = (n: number, d: number): number => Math.exp(-((6 * n * d + 1) ** 2) / 18 / n);

/** P(D⁺ₙ ≥ d), scipy.special.smirnov(n, d), for 0 ≤ d ≤ 1. */
export function smirnov(n: number, d: number): number {
  if (d <= 0) return 1;
  if (d >= 1) return 0;
  if (n === 1) return 1 - d;
  const whole = Math.floor(n * d);
  if (whole === 0 || (whole === 1 && n * d === 1)) return 1 - d * (1 + d) ** (n - 1);
  if (-2 * n * d * d < MIN_LOG) return 0;
  if (whole >= n - 1) return (1 - d) ** n;
  if (n > MAX_SERIES_N) return largeN(n, d);
  return seriesSum(n, d, n - whole - 1);
}
