/**
 * Two arms' beta posteriors compared: the probability that B's rate is the higher, the expected loss of
 * choosing B, and the equal-tailed interval of the lift pB / pA − 1. The probability is the exact finite
 * sum when a shape is whole and small enough, else a quadrature; the loss and the lift's distribution are
 * one-dimensional quadratures over A's density. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { brentRoot } from "./brent-math";
import { betaCdf, betaDensity } from "./distribution-families-math";
import { integrate } from "./quadrature";
import { logBeta, regularizedBetaFromLogs } from "./special-functions";
import { allRead, type Read } from "./table-args";

export interface BetaShape {
  alpha: number;
  beta: number;
}

// The exact sum runs over the whole shape's terms; past this many, the quadrature is used instead.
export const EXACT_TERMS = 10000;
// The quadrature's relative tolerance, and the spreads (in standard deviations) where its pieces break.
const RELATIVE_TOLERANCE = 1e-12;
const SPREADS = [-40, -12, -6, -3, -1, 0, 1, 3, 6, 12, 40];
// The lift's search runs over u = ln(1 + lift); the bracket's half-width doubles from the first until it holds
// the root, the last past where e^u overflows, so a heavy-tailed posterior's quantile is still bracketed.
const FIRST_HALF_WIDTH = 1;
const BRACKET_DOUBLINGS = 11;
const ROOT_TOLERANCE = 1e-13;

const meanOf = ({ alpha, beta }: BetaShape): number => alpha / (alpha + beta);
const spreadOf = ({ alpha, beta }: BetaShape): number => Math.sqrt((alpha * beta) / ((alpha + beta) ** 2 * (alpha + beta + 1)));
const upperTail = (x: number, { alpha, beta }: BetaShape): number => (x >= 1 ? 0 : regularizedBetaFromLogs(Math.log1p(-x), Math.log(x), beta, alpha));
const cdf = (x: number, { alpha, beta }: BetaShape): number => (x <= 0 ? 0 : x >= 1 ? 1 : betaCdf(x, alpha, beta));

/** Where the quadrature's pieces break: each shape's mean and spreads about it (scaled by `scale` for B), within [0, 1]. */
function breaksFor(a: BetaShape, b: BetaShape, scale = 1): number[] {
  const around = (shape: BetaShape, factor: number): number[] => SPREADS.map((k) => (meanOf(shape) + k * spreadOf(shape)) / factor);
  const inside = [...around(a, 1), ...around(b, scale)].filter((x) => x > 0 && x < 1);
  return [...new Set([0, ...inside, 1])].toSorted((x, y) => x - y);
}

/** A's density after x = y^(1/α), which for α < 1 takes away its singularity at 0: (1 − x)^(β−1) / (α·B(α, β)). */
const substitutedDensity = (x: number, { alpha, beta }: BetaShape): number => Math.exp((beta - 1) * Math.log1p(-x) - Math.log(alpha) - logBeta(alpha, beta));

/** ∫ A's density · g over [0, 1]; for A's α below 1, over y = x^α, where the integrand has no singularity at 0. */
function overA(a: BetaShape, b: BetaShape, g: (x: number) => number, scale = 1): number {
  const breaks = breaksFor(a, b, scale);
  if (a.alpha >= 1) return integrate((x) => (x <= 0 || x >= 1 ? 0 : betaDensity(x, a.alpha, a.beta) * g(x)), breaks, RELATIVE_TOLERANCE);
  const xOf = (y: number): number => y ** (1 / a.alpha);
  const integrand = (y: number): number => (y <= 0 || y >= 1 ? 0 : substitutedDensity(xOf(y), a) * g(xOf(y)));
  return integrate(integrand, [...new Set(breaks.map((x) => x ** a.alpha))], RELATIVE_TOLERANCE);
}

/** P(pB > pA) by the finite sum over B's whole α (Evan Miller's formula). */
function exactBBeatsA(a: BetaShape, b: BetaShape): number {
  const terms = Array.from({ length: b.alpha }, (_, i) =>
    Math.exp(logBeta(a.alpha + i, a.beta + b.beta) - Math.log(b.beta + i) - logBeta(1 + i, b.beta) - logBeta(a.alpha, a.beta)),
  );
  return Math.min(
    1,
    terms.reduce((sum, term) => sum + term, 0),
  );
}

const summable = (shape: BetaShape): boolean => Number.isInteger(shape.alpha) && shape.alpha <= EXACT_TERMS;

/** P(pB > pA) by the quadrature ∫ f_A(x) P(pB > x) dx, whatever the shapes. */
export const quadratureBBeatsA = (a: BetaShape, b: BetaShape): number => overA(a, b, (x) => upperTail(x, b));

/** P(pB > pA): the exact sum when either α is whole and within EXACT_TERMS, else the quadrature. */
export function probabilityBBetter(a: BetaShape, b: BetaShape): number {
  if (summable(b)) return exactBBeatsA(a, b);
  if (summable(a)) return 1 - exactBBeatsA(b, a);
  return quadratureBBeatsA(a, b);
}

/** E[max(pA − pB, 0)], the rate expected to be lost by choosing B: ∫ f_A(x) (x·F_B(x) − E[pB]·F_B⁺(x)) dx, B⁺ = Beta(αB + 1, βB). */
export function expectedLossOfB(a: BetaShape, b: BetaShape): number {
  const raised = { alpha: b.alpha + 1, beta: b.beta };
  return Math.max(
    0,
    overA(a, b, (x) => x * cdf(x, b) - meanOf(b) * cdf(x, raised)),
  );
}

/** P(ln pB − ln pA ≤ u) − p: the log ratio's distribution function, less the target. */
function logRatioBelow(a: BetaShape, b: BetaShape, p: number) {
  return (u: number): number => {
    const scale = Math.exp(u);
    return overA(a, b, (x) => cdf(scale * x, b), scale) - p;
  };
}

/** The bracket [lower, upper] about ln(E[pB] / E[pA]) where `f` changes sign, its half-width doubled each time; null when it never does. */
function bracketed(f: (u: number) => number, centre: number): [number, number] | null {
  const width = Array.from({ length: BRACKET_DOUBLINGS }, (_, index) => FIRST_HALF_WIDTH * 2 ** index).find(
    (span) => Math.sign(f(centre - span)) !== Math.sign(f(centre + span)),
  );
  return width === undefined ? null : [centre - width, centre + width];
}

/** The log ratio ln pB − ln pA's lower `tail` quantile. */
function logRatioQuantile(a: BetaShape, b: BetaShape, tail: number): Read<number> {
  const f = logRatioBelow(a, b, tail);
  const bracket = bracketed(f, Math.log(meanOf(b) / meanOf(a)));
  return bracket ? brentRoot(f, bracket[0], bracket[1], ROOT_TOLERANCE) : NUM_ERROR;
}

const liftOf = (u: number): Read<number> => (Number.isFinite(Math.expm1(u)) ? Math.expm1(u) : NUM_ERROR);

/** The lift pB / pA − 1's equal-tailed interval at `level`. Both ends come from a lower tail (the upper end as
 *  the arms swapped), since the upper tail's integrand piles up where A's density is singular at 0. */
export function liftInterval(a: BetaShape, b: BetaShape, level: number): Read<[number, number]> {
  const tail = (1 - level) / 2;
  const lower = logRatioQuantile(a, b, tail);
  if (isSpreadsheetErrorValue(lower)) return lower;
  const swappedLower = logRatioQuantile(b, a, tail);
  if (isSpreadsheetErrorValue(swappedLower)) return swappedLower;
  const ends = allRead([liftOf(lower), liftOf(-swappedLower)]);
  return isSpreadsheetErrorValue(ends) ? ends : [ends[0] ?? 0, ends[1] ?? 0];
}
