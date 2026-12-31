/**
 * The chi-square, F, gamma, beta, lognormal, Weibull and exponential distributions, and the
 * binomial, Poisson, hypergeometric and negative binomial ones: densities, both tails and
 * inverses. Built on the incomplete gamma and beta functions in special-functions.ts; each tail is
 * computed directly rather than as 1 minus the other, so a small probability keeps its digits.
 */

import { scaledOnce } from "./scaled-once-math";
import { SMALLEST_NORMAL } from "../decimalText";
import { logBeta, logGamma, regularizedBetaFromLogs, regularizedGammaLower, regularizedGammaUpper, stirlingRemainder } from "./special-functions";
import { exactLambda } from "./exactLambda";
import { log1pmx } from "./log1pmx";
import { isNearBetaMean } from "./largeShapeBeta";
import { normalCdf, normalQuantile } from "./distribution-math";
import { binomialTerm, binomialTermOfSides, poissonTerm } from "./binomialTerm";
import { targetScale } from "./subnormal-target-math";
import { bracketMidpoint, doubledBracketTop } from "./doubling-bracket-math";

const LN2 = Math.LN2;
const MAX_BISECTIONS = 1100;
const RELATIVE_WIDTH = 1e-15;
// The incomplete beta loses a few ulps, so a cumulative that is exactly alpha can read just below it.
const TIE_TOLERANCE = 1e-12;

// ---------------------------------------------------------------- inverses

/** A tail as an inverse reads it: `tail(x, scale)` is scale times the tail at x, for a power-of-2 scale. */
type ScaledTail = (x: number, scale: number) => number;

/** The x in [low, high] where the increasing `cdf` reaches `p`, the bracket widened upward until
 *  it holds the answer, then bisected until it is as narrow as a double can tell; NaN where the answer
 *  is past the largest double. Both sides are compared at the target's scale. */
function invertIncreasing(cdf: ScaledTail, p: number, low: number, high: number): number {
  const scale = targetScale(p);
  const target = p * scale;
  const bracket = { low, high: doubledBracketTop(high, (x) => cdf(x, scale) < target) };
  if (Number.isNaN(bracket.high)) return Number.NaN;
  for (let step = 0; step < MAX_BISECTIONS; step += 1) {
    const middle = bracketMidpoint(bracket.low, bracket.high);
    if (middle === bracket.low || middle === bracket.high) break;
    if (cdf(middle, scale) < target) bracket.low = middle;
    else bracket.high = middle;
    if (bracket.high - bracket.low <= RELATIVE_WIDTH * Math.abs(middle)) break;
  }
  return bracketMidpoint(bracket.low, bracket.high);
}

/** The x where the decreasing `upper` tail falls to `q`: where the increasing `-upper` reaches `-q`. */
const invertDecreasing = (upper: ScaledTail, q: number, low: number, high: number): number => invertIncreasing((x, scale) => -upper(x, scale), -q, low, high);

// ---------------------------------------------------------------- chi-square

export const chiSquareCdf = (x: number, df: number, scale = 1): number => regularizedGammaLower(df / 2, x / 2, scale);
export const chiSquareUpper = (x: number, df: number, scale = 1): number => regularizedGammaUpper(df / 2, x / 2, scale);

export function chiSquareDensity(x: number, df: number): number {
  if (x === 0) return df === 2 ? 0.5 : df < 2 ? Infinity : 0;
  return Math.exp((df / 2 - 1) * Math.log(x) - x / 2 - (df / 2) * LN2 - logGamma(df / 2));
}

export const chiSquareQuantile = (p: number, df: number): number => (p === 0 ? 0 : invertIncreasing((x, scale) => chiSquareCdf(x, df, scale), p, 0, df + 1));
export const chiSquareUpperQuantile = (q: number, df: number): number =>
  q === 1 ? 0 : invertDecreasing((x, scale) => chiSquareUpper(x, df, scale), q, 0, df + 1);

// ---------------------------------------------------------------- F

/** ln of d1·x / (d1·x + d2) and of d2 / (d1·x + d2), the beta variable of the F distribution, each as
 *  −ln(1 + the other over it): a difference of two large logs would leave the large shapes' expansion
 *  an x already off in its last digits, which it magnifies. */
export function fBetaLogs(x: number, d1: number, d2: number): { logX: number; logComplement: number } {
  const ratio = overflowSafeRatio(x, d1, d2);
  if (Number.isFinite(ratio)) return { logX: -Math.log1p(1 / ratio), logComplement: -Math.log1p(ratio) };
  const logRatio = Math.log(d1) + Math.log(x) - Math.log(d2);
  return { logX: -Math.exp(-logRatio), logComplement: -logRatio };
}

// A quantile's bracket reaches an x near the largest double, where d1·x overflows and d1·(x / d2) may not.
function overflowSafeRatio(x: number, d1: number, d2: number): number {
  const product = d1 * x;
  return Number.isFinite(product) ? product / d2 : d1 * (x / d2);
}

export function fCdf(x: number, d1: number, d2: number, scale = 1): number {
  if (x <= 0) return 0;
  const { logX, logComplement } = fBetaLogs(x, d1, d2);
  return regularizedBetaFromLogs(logX, logComplement, d1 / 2, d2 / 2, scale);
}

export function fUpper(x: number, d1: number, d2: number, scale = 1): number {
  if (x <= 0) return scale;
  const { logX, logComplement } = fBetaLogs(x, d1, d2);
  return regularizedBetaFromLogs(logComplement, logX, d2 / 2, d1 / 2, scale);
}

// A two-sided p is twice the smaller tail.
const TWO_SIDES = 2;

/** Twice the smaller F tail at x, each tail doubled before its last rounding where it is subnormal. */
export const fTwoSided = (x: number, d1: number, d2: number): number =>
  Math.min(
    scaledOnce(TWO_SIDES, (scale) => fCdf(x, d1, d2, scale)),
    scaledOnce(TWO_SIDES, (scale) => fUpper(x, d1, d2, scale)),
  );

export function fDensity(x: number, d1: number, d2: number): number {
  if (x === 0) return d1 === 2 ? 1 : d1 < 2 ? Infinity : 0;
  const ratio = d2 / d1 / x;
  if (ratio < 1) return fDensityPastRatio(x, ratio, d1, d2);
  const total = d1 * x + d2;
  const lower = (d1 * x) / total;
  if (lower < SMALLEST_NORMAL) return fDensityOfLogSides(x, d1, d2, [Math.log(d1) + Math.log(x) - Math.log(total), -Math.log1p((d1 * x) / d2)]);
  return betaDensity(lower, d1 / 2, d2 / 2) * (d1 / total) * (d2 / total);
}

// Past d1·x = d2 the smaller side d2 / (d1·x + d2) goes to the mirrored beta: the larger would round to
// 1, and it is written through d2 / (d1·x), which cannot overflow as d1·x can.
function fDensityPastRatio(x: number, ratio: number, d1: number, d2: number): number {
  const upper = ratio / (1 + ratio);
  if (upper < SMALLEST_NORMAL) return fDensityOfLogSides(x, d1, d2, [-Math.log1p(ratio), Math.log(d2) - Math.log(d1) - Math.log(x) - Math.log1p(ratio)]);
  return (betaDensity(upper, d2 / 2, d1 / 2) * upper) / (x * (1 + ratio));
}

// A side below the smallest normal double has lost its digits, so the density is taken from the logs of
// both sides: u^(d1/2) (1 − u)^(d2/2) / (x B(d1/2, d2/2)). No large shapes cancel this far from the mean.
const fDensityOfLogSides = (x: number, d1: number, d2: number, [logLower, logUpper]: [number, number]): number =>
  Math.exp((d1 / 2) * logLower + (d2 / 2) * logUpper - Math.log(x) - logBeta(d1 / 2, d2 / 2));

export const fQuantile = (p: number, d1: number, d2: number): number => (p === 0 ? 0 : invertIncreasing((x, scale) => fCdf(x, d1, d2, scale), p, 0, 2));
export const fUpperQuantile = (q: number, d1: number, d2: number): number => (q === 1 ? 0 : invertDecreasing((x, scale) => fUpper(x, d1, d2, scale), q, 0, 2));

// ---------------------------------------------------------------- gamma, exponential, Weibull

/** P(X ≤ x), times `tailScale` (a power of 2) where an inverse asks for it. */
export const gammaCdf = (x: number, shape: number, scale: number, tailScale = 1): number => regularizedGammaLower(shape, x / scale, tailScale);

export function gammaDensity(x: number, shape: number, scale: number): number {
  if (x === 0) return shape === 1 ? 1 / scale : shape < 1 ? Infinity : 0;
  return Math.exp((shape - 1) * Math.log(x) - x / scale - shape * Math.log(scale) - logGamma(shape));
}

export const gammaQuantile = (p: number, shape: number, scale: number): number =>
  p === 0 ? 0 : invertIncreasing((x, tailScale) => gammaCdf(x, shape, scale, tailScale), p, 0, scale * (shape + 1));
export const gammaUpperQuantile = (q: number, shape: number, scale: number): number =>
  q === 1 ? 0 : invertDecreasing((x, tailScale) => regularizedGammaUpper(shape, x / scale, tailScale), q, 0, scale * (shape + 1));

export const exponentialCdf = (x: number, rate: number): number => -Math.expm1(-rate * x);
export const exponentialDensity = (x: number, rate: number): number => rate * Math.exp(-rate * x);

export const weibullCdf = (x: number, shape: number, scale: number): number => -Math.expm1(-((x / scale) ** shape));

export function weibullDensity(x: number, shape: number, scale: number): number {
  if (x === 0) return shape === 1 ? 1 / scale : shape < 1 ? Infinity : 0;
  return (shape / scale) * (x / scale) ** (shape - 1) * Math.exp(-((x / scale) ** shape));
}

// ---------------------------------------------------------------- beta

export const betaCdf = (x: number, alpha: number, beta: number, scale = 1): number => regularizedBetaFromLogs(Math.log(x), Math.log1p(-x), alpha, beta, scale);

export function betaDensity(x: number, alpha: number, beta: number): number {
  if (x === 0) return alpha === 1 ? Math.exp(-logBeta(alpha, beta)) : alpha < 1 ? Infinity : 0;
  if (x === 1) return beta === 1 ? Math.exp(-logBeta(alpha, beta)) : beta < 1 ? Infinity : 0;
  const lambda = exactLambda(alpha, beta, x, 1 - x);
  if (isNearBetaMean(alpha, beta, lambda)) return largeShapeBetaDensity(x, alpha, beta, lambda);
  return Math.exp((alpha - 1) * Math.log(x) + (beta - 1) * Math.log1p(-x) - logBeta(alpha, beta));
}

const TWO_PI = 2 * Math.PI;

/** The beta density near the mean of two large shapes, where the logarithms of x^(α−1), (1−x)^(β−1)
 *  and B(α, β) cancel digits away (all of them for shapes near 1E200), by Stirling's form:
 *  √(αβ / 2π(α+β)) · e^(−f − δ) / (x(1−x)). f is the distance from the mean as the large-shape
 *  incomplete beta writes it (through λ and log1pmx, which do not cancel), δ = δ(α) + δ(β) − δ(α+β) the
 *  Stirling remainders. αβ/(α+β) is taken as β/(1 + β/α), which neither overflows nor rounds away. */
function largeShapeBetaDensity(x: number, alpha: number, beta: number, lambda: number): number {
  return largeShapeLogitDensity(alpha, beta, lambda) / (x * (1 - x));
}

/** x(1−x) times the beta density near the mean of two large shapes, which is the density of logit(x): Stirling's
 *  form above without its last division, so a 1 − x far below a double's spacing is never formed. The form is exact
 *  for any shapes and λ, and stays accurate beside one huge shape however small the other; where λ rounds to −α or
 *  β it reads 0, in a tail far below anything an integral across it keeps. */
export function largeShapeLogitDensity(alpha: number, beta: number, lambda: number): number {
  const f = -alpha * log1pmx(-lambda / alpha) - beta * log1pmx(lambda / beta);
  const remainders = stirlingRemainder(alpha) + stirlingRemainder(beta) - stirlingRemainder(alpha + beta);
  const root = Math.sqrt(beta / (1 + beta / alpha) / TWO_PI);
  return root * Math.exp(-f - remainders);
}

const MEDIAN_PROBABILITY = 0.5;
const betaUpper = (x: number, alpha: number, beta: number, scale: number): number => regularizedBetaFromLogs(Math.log1p(-x), Math.log(x), beta, alpha, scale);

// Above ½ the upper tail is inverted instead: 1 − p is exact there, and the tail keeps the digits a
// cumulative near 1 has lost.
export const betaQuantile = (p: number, alpha: number, beta: number): number => {
  if (p === 1) return 1;
  return p > MEDIAN_PROBABILITY
    ? invertDecreasing((x, scale) => betaUpper(x, alpha, beta, scale), 1 - p, 0, 1)
    : invertIncreasing((x, scale) => betaCdf(x, alpha, beta, scale), p, 0, 1);
};

/** The x whose upper tail P(X > x) is q, as scipy's beta.isf: below ½ the tail itself is inverted, so a
 *  small q keeps the digits 1 − q would lose. */
export const betaUpperQuantile = (q: number, alpha: number, beta: number): number => {
  if (q === 0) return 1;
  return q < MEDIAN_PROBABILITY ? invertDecreasing((x, scale) => betaUpper(x, alpha, beta, scale), q, 0, 1) : betaQuantile(1 - q, alpha, beta);
};

// ---------------------------------------------------------------- lognormal

export const lognormalCdf = (x: number, mean: number, sd: number): number => normalCdf((Math.log(x) - mean) / sd);

export function lognormalDensity(x: number, mean: number, sd: number): number {
  const z = (Math.log(x) - mean) / sd;
  return Math.exp(-0.5 * z * z) / (x * sd * Math.sqrt(2 * Math.PI));
}

export const lognormalQuantile = (p: number, mean: number, sd: number): number => Math.exp(mean + sd * normalQuantile(p));

// ---------------------------------------------------------------- binomial

export const binomialPmf = (successes: number, trials: number, p: number): number => binomialTerm(successes, trials, p, 1 - p);

/** P(S ≤ s) = I_{1−p}(n − s, s + 1), times `scale` (a power of 2) where an inverse asks for it. */
export function binomialCdf(successes: number, trials: number, p: number, scale = 1): number {
  if (successes >= trials || p === 0) return scale;
  if (p === 1) return 0;
  return regularizedBetaFromLogs(Math.log1p(-p), Math.log(p), trials - successes, successes + 1, scale);
}

/** BINOM.INV: the smallest s with P(S ≤ s) ≥ alpha, found by halving 0..n, both compared at alpha's scale; NaN where
 *  the cumulative cannot be computed. */
export function binomialQuantile(trials: number, p: number, alpha: number): number {
  const range = { low: 0, high: trials };
  const scale = targetScale(alpha);
  const reached = alpha * scale * (1 - TIE_TOLERANCE);
  // Past 2^53 a double skips integers, so `middle + 1` can stay at `middle`; the cap ends the search there.
  for (let step = 0; step < MAX_BISECTIONS && range.low < range.high; step += 1) {
    const middle = range.low + Math.floor((range.high - range.low) / 2);
    const cumulative = binomialCdf(middle, trials, p, scale);
    if (Number.isNaN(cumulative)) return Number.NaN;
    if (cumulative >= reached) range.high = middle;
    else range.low = middle + 1;
  }
  // `high` always meets alpha (it starts at the trial count, where the cumulative is 1); a stalled search ends on it.
  return range.high;
}

/** P(S > s) = I_p(s + 1, n − s), as scipy's binom.sf: 1 below 0 and 0 from the trials on. */
export function binomialUpper(successes: number, trials: number, p: number): number {
  if (successes < 0) return 1;
  if (successes >= trials || p === 0) return 0;
  if (p === 1) return 1;
  return regularizedBetaFromLogs(Math.log(p), Math.log1p(-p), successes + 1, trials - successes);
}

// ---------------------------------------------------------------- Poisson

export const poissonPmf = (events: number, mean: number): number => poissonTerm(events, mean);

/** P(X ≤ k) = Q(k + 1, mean). */
export const poissonCdf = (events: number, mean: number): number => (mean === 0 ? 1 : regularizedGammaUpper(events + 1, mean));

// ---------------------------------------------------------------- hypergeometric

/** The draws of a hypergeometric distribution: a sample of `sampleSize` from `population`
 *  items, `successes` of which count. */
export interface Hypergeometric {
  sampleSize: number;
  successes: number;
  population: number;
}

export function hypergeometricPmf(k: number, { sampleSize, successes, population }: Hypergeometric): number {
  if (k < Math.max(0, sampleSize - population + successes) || k > Math.min(sampleSize, successes)) return 0;
  // C(K, k) C(N − K, n − k) / C(N, n), each binomial coefficient a binomial term at p = n / N, whose powers cancel.
  const [p, q] = [sampleSize / population, (population - sampleSize) / population];
  const failures = population - successes;
  // The denominator is the most likely term, near 1/√N, so dividing first cannot overflow, and the two
  // small numerators are not multiplied into an underflow while their ratio still holds a value.
  return (binomialTerm(k, successes, p, q) / binomialTerm(sampleSize, population, p, q)) * binomialTerm(sampleSize - k, failures, p, q);
}

export function hypergeometricCdf(k: number, draws: Hypergeometric): number {
  const lowest = Math.max(0, draws.sampleSize - draws.population + draws.successes);
  const terms = Array.from({ length: Math.max(0, k - lowest + 1) }, (_, offset) => hypergeometricPmf(lowest + offset, draws));
  return Math.min(
    1,
    terms.reduce((sum, term) => sum + term, 0),
  );
}

// ---------------------------------------------------------------- negative binomial

/** C(f + s − 1, f) pˢ (1 − p)ᶠ = s / (f + s) · C(f + s, s) pˢ (1 − p)ᶠ. */
export function negativeBinomialPmf(failures: number, successes: number, p: number): number {
  const trials = successes + failures;
  // The total is taken only when it holds both counts: past the largest double, or with one count
  // lost in the other's rounding (1E308 + 1), the term is computed from its two sides.
  if (Number.isFinite(trials) && trials - successes === failures) return (successes / trials) * binomialTerm(successes, trials, p, 1 - p);
  return binomialTermOfSides(successes, failures, p, 1 - p) / (1 + failures / successes);
}

/** P(F ≤ f) = I_p(s, f + 1). */
export const negativeBinomialCdf = (failures: number, successes: number, p: number): number =>
  p === 1 ? 1 : regularizedBetaFromLogs(Math.log(p), Math.log1p(-p), successes, failures + 1);
