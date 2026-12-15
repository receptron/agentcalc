/**
 * Two arms' beta posteriors compared: the probability that B's rate is the higher, the expected loss of
 * choosing B, and the equal-tailed interval of the lift pB / pA − 1. The probability is the exact finite
 * sum when a shape is whole and small enough, else a quadrature; the loss and the lift's distribution are
 * one-dimensional quadratures over A's density. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { cdfAt, hasSmallBeta, meanOf, overBeta, scaledPoint, upperTailAt, type BetaShape } from "./beta-quadrature-math";
import { brentRoot } from "./brent-math";
import { logBeta } from "./special-functions";
import { allRead, type Read } from "./table-args";

// The exact sum runs over the whole shape's terms; past this many, the quadrature is used instead.
export const EXACT_TERMS = 10000;
// The lift's search runs over u = ln(1 + lift); the bracket's half-width doubles from the first until it holds
// the root, the last past where e^u overflows, so a heavy-tailed posterior's quantile is still bracketed.
const FIRST_HALF_WIDTH = 1;
const BRACKET_DOUBLINGS = 11;
const ROOT_TOLERANCE = 1e-13;
/** An empirical filter on B's β for the complement (see quadratureBBeatsA); the issue's cases sit far below it. */
const TINY_BETA = 2 ** -20;
/** Above this the upper integral is near enough to 1 for the complement to be tried (see quadratureBBeatsA). */
const NEAR_ONE = 0.99;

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

/** P(pB > pA) by the quadrature ∫ f_A(x) P(pB > x) dx, whatever the shapes; its rounding is kept inside [0, 1] as the exact sum's is.
 *  A permit, measured rather than proved: where A's β is below 3, B's β below TINY_BETA and B's α at least 1, and that integral is past
 *  NEAR_ONE, the answer is 1 − ∫ f_A(x) P(pB ≤ x) dx instead, which on generated shapes there was never further from
 *  the reference. Everywhere else the upper integral stands, because the complement measured worse in places outside
 *  it: over x, where only A's α is small, where B's β is huge or merely small or B's α is below 1, and between one half and NEAR_ONE. */
export function quadratureBBeatsA(a: BetaShape, b: BetaShape): number {
  const upper = overBeta(a, b, (point) => upperTailAt(point, b));
  const probability = hasSmallBeta(a) && b.beta < TINY_BETA && b.alpha >= 1 && upper > NEAR_ONE ? 1 - overBeta(a, b, (point) => cdfAt(point, b)) : upper;
  return Math.min(1, Math.max(0, probability));
}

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
    overBeta(a, b, (point) => point.x * cdfAt(point, b) - meanOf(b) * cdfAt(point, raised)),
  );
}

/** P(ln pB − ln pA ≤ u) − p: the log ratio's distribution function, less the target. */
function logRatioBelow(a: BetaShape, b: BetaShape, p: number) {
  return (u: number): number => {
    const scale = Math.exp(u);
    return (
      overBeta(
        a,
        b,
        (point) => {
          const scaled = scaledPoint(point, u);
          return scaled ? cdfAt(scaled, b) : 1;
        },
        scale,
      ) - p
    );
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
