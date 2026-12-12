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
import type { Read } from "./table-args";

export interface BetaShape {
  alpha: number;
  beta: number;
}

// The exact sum runs over the whole shape's terms; past this many, the quadrature is used instead.
export const EXACT_TERMS = 10000;
// The quadrature's relative tolerance, and the spreads (in standard deviations) where its pieces break.
const RELATIVE_TOLERANCE = 1e-12;
const SPREADS = [-40, -12, -6, -3, -1, 0, 1, 3, 6, 12, 40];
// The lift's search runs over u = ln(1 + lift); the bracket grows by this much a side until it holds the root.
const BRACKET_STEP = 1;
const BRACKET_GROWTHS = 60;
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

/** ∫ A's density · g over [0, 1]. */
const overA = (a: BetaShape, b: BetaShape, g: (x: number) => number, scale = 1): number =>
  integrate((x) => (x <= 0 || x >= 1 ? 0 : betaDensity(x, a.alpha, a.beta) * g(x)), breaksFor(a, b, scale), RELATIVE_TOLERANCE);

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

/** P(pB / pA − 1 ≤ e^u − 1) − p: the lift's distribution function on u = ln(1 + lift), less the target. */
function liftBelow(a: BetaShape, b: BetaShape, p: number) {
  return (u: number): number => {
    const scale = Math.exp(u);
    return p < 1 / 2 ? overA(a, b, (x) => cdf(scale * x, b), scale) - p : 1 - p - overA(a, b, (x) => upperTail(scale * x, b), scale);
  };
}

/** The bracket [lower, upper] about ln(E[pB] / E[pA]) where `f` changes sign, grown a step a side at a time; null when it never does. */
function bracketed(f: (u: number) => number, centre: number): [number, number] | null {
  const width = Array.from({ length: BRACKET_GROWTHS }, (_, index) => (index + 1) * BRACKET_STEP).find(
    (span) => Math.sign(f(centre - span)) !== Math.sign(f(centre + span)),
  );
  return width === undefined ? null : [centre - width, centre + width];
}

/** The lift's p quantile: the q with P(pB / pA − 1 ≤ q) = p. */
function liftQuantile(a: BetaShape, b: BetaShape, p: number): Read<number> {
  const f = liftBelow(a, b, p);
  const bracket = bracketed(f, Math.log(meanOf(b) / meanOf(a)));
  if (!bracket) return NUM_ERROR;
  const u = brentRoot(f, bracket[0], bracket[1], ROOT_TOLERANCE);
  return isSpreadsheetErrorValue(u) ? u : Math.expm1(u);
}

/** The lift pB / pA − 1's equal-tailed interval at `level`. */
export function liftInterval(a: BetaShape, b: BetaShape, level: number): Read<[number, number]> {
  const tail = (1 - level) / 2;
  const lower = liftQuantile(a, b, tail);
  if (isSpreadsheetErrorValue(lower)) return lower;
  const upper = liftQuantile(a, b, 1 - tail);
  return isSpreadsheetErrorValue(upper) ? upper : [lower, upper];
}
