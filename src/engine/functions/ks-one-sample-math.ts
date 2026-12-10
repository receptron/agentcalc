/**
 * The one-sample two-sided Kolmogorov-Smirnov test as scipy.stats.kstest(x, cdf) with method "auto",
 * which always takes the exact distribution, kstwo.sf. kstwo.sf picks its method as
 * scipy/stats/_ksstats.py's `_kolmogn` does (Simard & L'Ecuyer 2011): the Ruben-Gambino closed forms
 * at either end, twice Smirnov's one-sided tail for large d, Durbin's matrix or Pomeranz's recursion
 * for small n, and Durbin's matrix or the Pelz-Good series for large n.
 */

import { durbinCdf, pomeranzCdf } from "./ks-exact-math";
import { smirnov } from "./ks-smirnov-math";

/** Up to this many values scipy computes the exact methods; past it, the large-n ones. */
const SMALL_N = 140;
/** n·d² up to which scipy takes Durbin's matrix for small n, and then Pomeranz's recursion. */
const [SMALL_DURBIN_UPTO, SMALL_POMERANZ_UPTO] = [0.754693, 4];
/** For large n: n·d² from which the tail is 0, and from which it is twice Smirnov's. */
const [LARGE_ZERO_FROM, LARGE_SMIRNOV_FROM] = [370, 2.2];
/** For large n, Durbin's matrix while n is at most this and n·d^1.5 at most the next; else Pelz-Good. */
const [LARGE_DURBIN_MAX_N, LARGE_DURBIN_MAX_SPREAD] = [100_000, 1.4];
/** The coefficients of Stirling's series in log n! − n log n, highest power first, as scipy's. */
const STIRLING = [
  -2.955065359477124183e-2, 6.4102564102564102564e-3, -1.9175269175269175269e-3, 8.4175084175084175084e-4, -5.952380952380952381e-4, 7.9365079365079365079e-4,
  -2.7777777777777777778e-3, 8.3333333333333333333e-2,
];
/** Below this log the Pelz-Good series' q underflows. */
const MIN_LOG = -708;

const clip = (p: number): number => Math.min(1, Math.max(0, p));

/** log(n! / nⁿ) by Stirling's series, as `_log_nfactorial_div_n_pow_n`. */
function logFactorialOverPower(n: number): number {
  const inverse = 1 / n;
  const series = STIRLING.reduce((sum, coefficient) => sum * (inverse / n) + coefficient, 0);
  return Math.log(n) / 2 - n + Math.log(2 * Math.PI) / 2 + inverse * series;
}

/** Ruben and Gambino's P(Dₙ ≤ d) for 1/2n < d ≤ 1/n: n! (2d − 1/n)ⁿ. */
function smallDCdf(n: number, t: number): number {
  if (n > SMALL_N) return Math.exp(logFactorialOverPower(n) + n * Math.log(2 * t - 1));
  return Array.from({ length: n }, (_, at) => at + 1).reduce((product, i) => product * (i * (1 / n) * (2 * t - 1)), 1);
}

/** The Pelz-Good sums K₀ … K₃ before the 1/√n powers, as `_kolmogn_PelzGood`. */
function pelzGoodTerms(z: number): number[] {
  const [z2, z4, z6] = [z ** 2, z ** 4, z ** 6];
  const [pi2, pi4, pi6] = [Math.PI ** 2, Math.PI ** 4, Math.PI ** 6];
  const q = Math.exp(-pi2 / 8 / z2);
  const coefficients = (m: number): number[] => [
    1,
    -z2 + (pi2 / 4) * m ** 2,
    6 * z6 + 2 * z4 + (((2 * z4 - 5 * z2) * pi2) / 4) * m ** 2 + ((pi4 * (1 - 2 * z2)) / 16) * m ** 4,
    -30 * z6 -
      90 * z ** 8 +
      ((pi2 * (135 * z4 - 96 * z6)) / 4) * m ** 2 +
      ((pi4 * (-60 * z2 + 212 * z4)) / 16) * m ** 4 +
      ((pi6 * (5 - 30 * z2)) / 64) * m ** 6,
  ];
  const ks = Array.from({ length: Math.ceil((16 * z) / Math.PI) }, (_, at) => Math.ceil((16 * z) / Math.PI) - at);
  const sums = ks.reduce((terms, k) => coefficients(2 * k - 1).map((coefficient, at) => (terms[at] ?? 0) * q ** (8 * k) + coefficient), [0, 0, 0, 0]);
  const divisors = [z, 6 * z4, 72 * z ** 7, 6480 * z ** 10];
  return sums.map((sum, at) => (sum * q * Math.sqrt(2 * Math.PI)) / (divisors[at] ?? 1)).map((term, at) => term + pelzGoodExtra(z, ks, at));
}

/** The Jacobi-theta corrections scipy adds to K₂ and K₃. */
function pelzGoodExtra(z: number, ks: number[], at: number): number {
  const q = Math.exp(-(Math.PI ** 2) / 2 / z ** 2);
  const base = Math.PI ** 2 * Math.sqrt(2 * Math.PI);
  const root3z = Math.sqrt(3) * z;
  if (at === 2) return (ks.reduce((sum, k) => sum + k ** 2 * q ** (k ** 2), 0) * base) / (-36 * z ** 3);
  if (at !== 3) return 0;
  return (ks.reduce((sum, k) => sum + (root3z + Math.PI * k) * (root3z - Math.PI * k) * k ** 2 * q ** (k ** 2), 0) * base) / (216 * z ** 6);
}

/** P(Dₙ ≤ d) by the Pelz-Good series. */
function pelzGoodCdf(n: number, d: number): number {
  const z = Math.sqrt(n) * d;
  if (-(Math.PI ** 2) / 8 / z ** 2 < MIN_LOG) return 0;
  return pelzGoodTerms(z).reduce((sum, term, at) => sum + term / n ** (at / 2), 0);
}

/** P(Dₙ ≥ d) for n above SMALL_N and d below one half. */
function largeNTail(n: number, d: number): number {
  const nd2 = n * d * d;
  if (nd2 >= LARGE_ZERO_FROM) return 0;
  if (nd2 >= LARGE_SMIRNOV_FROM) return clip(2 * smirnov(n, d));
  const exact = n <= LARGE_DURBIN_MAX_N && n * d ** 1.5 <= LARGE_DURBIN_MAX_SPREAD;
  return clip(1 - (exact ? durbinCdf(n, d) : pelzGoodCdf(n, d)));
}

/** P(Dₙ ≥ d) for n at most SMALL_N and d below one half. */
function smallNTail(n: number, d: number): number {
  const nd2 = n * d * d;
  if (nd2 <= SMALL_DURBIN_UPTO) return clip(1 - durbinCdf(n, d));
  if (nd2 <= SMALL_POMERANZ_UPTO) return clip(1 - pomeranzCdf(n, d));
  return clip(2 * smirnov(n, d));
}

/** scipy.stats.kstwo.sf(d, n): P(Dₙ ≥ d) for the two-sided statistic of n values. */
export function kolmogorovTail(n: number, d: number): number {
  if (d >= 1) return 0;
  if (d <= 0) return 1;
  const t = n * d;
  if (t <= 1) return t <= 0.5 ? 1 : clip(1 - smallDCdf(n, t));
  if (t >= n - 1) return clip(2 * (1 - d) ** n);
  if (d >= 0.5) return clip(2 * smirnov(n, d));
  return n <= SMALL_N ? smallNTail(n, d) : largeNTail(n, d);
}

/** D = max(D⁺, D⁻) of sorted CDF values against the empirical steps, as scipy's `_compute_d`. */
export function kolmogorovStatistic(sortedCdfs: number[]): number {
  const n = sortedCdfs.length;
  const above = sortedCdfs.reduce((most, cdf, at) => Math.max(most, (at + 1) / n - cdf), -Infinity);
  const below = sortedCdfs.reduce((most, cdf, at) => Math.max(most, cdf - at / n), -Infinity);
  return above > below ? above : below;
}

export interface KsResult {
  statistic: number;
  pvalue: number;
}

/** kstest(values, cdf): the statistic of the values against `cdf` and kstwo.sf of it. */
export function kolmogorovOneSample(values: number[], cdf: (x: number) => number): KsResult {
  const statistic = kolmogorovStatistic([...values].sort((a, b) => a - b).map(cdf));
  return { statistic, pvalue: kolmogorovTail(values.length, statistic) };
}
