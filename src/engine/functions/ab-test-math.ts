/**
 * Two arms' beta posteriors compared: the probability that B's rate is the higher, the expected loss of
 * choosing B, and the equal-tailed interval of the lift pB / pA − 1. The probability is the exact finite
 * sum when an α is whole and small enough and the arms' βs have a finite sum, else a quadrature; the loss and the lift's distribution are
 * one-dimensional quadratures over A's density, by the `BetaQuadrature` the caller picks for the counts. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { meanOf, pointAtX, type BetaQuadrature, type BetaShape } from "./beta-quadrature-math";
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
// Each term's ln B(αA + i, βA + βB) needs the two βs' sum, which can pass the largest double.
const sumsBetas = (a: BetaShape, b: BetaShape): boolean => Number.isFinite(a.beta + b.beta);

/** P(pB > pA) by the quadrature ∫ f_A(x) P(pB > x) dx, whatever the shapes; its rounding is kept inside [0, 1] as the exact sum's is. */
export const quadratureBBeatsA = (a: BetaShape, b: BetaShape, quadrature: BetaQuadrature): number =>
  Math.min(
    1,
    Math.max(
      0,
      quadrature.overBeta(a, b, (point) => quadrature.upperTailAt(point, b)),
    ),
  );

/** P(pB > pA): the exact sum when either α is whole and within EXACT_TERMS and βA + βB is finite, else the quadrature. */
export function probabilityBBetter(a: BetaShape, b: BetaShape, quadrature: BetaQuadrature): number {
  if (sumsBetas(a, b) && summable(b)) return exactBBeatsA(a, b);
  if (sumsBetas(a, b) && summable(a)) return 1 - exactBBeatsA(b, a);
  return quadratureBBeatsA(a, b, quadrature);
}

/** A loss kept within [0, the most it can be beside A]; NaN stays NaN. */
function boundedLoss(loss: number, a: BetaShape, quadrature: BetaQuadrature): number {
  return Number.isFinite(loss) ? Math.min(Math.max(0, loss), quadrature.lossCeiling(a)) : loss;
}

/** E[max(pA − pB, 0)], the rate expected to be lost by choosing B: ∫ f_A(x) E[max(x − pB, 0)] dx. */
const lossOfB = (a: BetaShape, b: BetaShape, quadrature: BetaQuadrature): number =>
  boundedLoss(quadrature.overBeta(a, b, quadrature.conditionalLoss(b)), a, quadrature);

const mirrored = ({ alpha, beta }: BetaShape): BetaShape => ({ alpha: beta, beta: alpha });

const HALF_POINT = pointAtX(1 / 2);

/** E[max(pA − pB, 0); pA ≤ ½]: ∫ f_A(x) E[max(x − pB, 0)] dx over (0, ½]. */
function lossBelowHalf(a: BetaShape, b: BetaShape, quadrature: BetaQuadrature): number {
  const conditional = quadrature.conditionalLoss(b);
  return quadrature.overBeta(a, b, (point) => (point.x <= HALF_POINT.x ? conditional(point) : 0));
}

/** The loss over pB < pA in three parts: both below ½; both above it, reflected (p → 1 − p) and swapped; and across
 *  it, as pA − pB = (pA − ½) + (½ − pB). Each conditional loss is read at points below ½, so none subtracts two
 *  numbers near 1, and the arms' mass near 1 enters through P(pA > ½) and P(pB < ½) wherever it lies. */
export function lossSplitAtHalf(a: BetaShape, b: BetaShape, quadrature: BetaQuadrature): number {
  const crossing =
    quadrature.upperTailAt(HALF_POINT, a) * quadrature.conditionalLoss(b)(HALF_POINT) +
    quadrature.cdfAt(HALF_POINT, b) * quadrature.conditionalLoss(mirrored(a))(HALF_POINT);
  return lossBelowHalf(a, b, quadrature) + lossBelowHalf(mirrored(b), mirrored(a), quadrature) + crossing;
}

/** E[max(pA − pB, 0)]: split at ½ where the quadrature says so (`splitsLossAtHalf`), unless a reflected arm cannot be
 *  placed, and else whole in the arms' own orientation. */
export function expectedLossOfB(a: BetaShape, b: BetaShape, quadrature: BetaQuadrature): number {
  const split = quadrature.splitsLossAtHalf ? boundedLoss(lossSplitAtHalf(a, b, quadrature), a, quadrature) : Number.NaN;
  return Number.isNaN(split) ? lossOfB(a, b, quadrature) : split;
}

/** P(ln pB − ln pA ≤ u) − p: the log ratio's distribution function, less the target. */
function logRatioBelow(a: BetaShape, b: BetaShape, p: number, quadrature: BetaQuadrature) {
  return (u: number): number => {
    const scale = Math.exp(u);
    return (
      quadrature.overBeta(
        a,
        b,
        (point) => {
          const scaled = quadrature.scaledPoint(point, u);
          return scaled ? quadrature.cdfAt(scaled, b) : 1;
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
function logRatioQuantile(a: BetaShape, b: BetaShape, tail: number, quadrature: BetaQuadrature): Read<number> {
  const f = logRatioBelow(a, b, tail, quadrature);
  const bracket = bracketed(f, Math.log(meanOf(b) / meanOf(a)));
  return bracket ? brentRoot(f, bracket[0], bracket[1], ROOT_TOLERANCE) : NUM_ERROR;
}

const liftOf = (u: number): Read<number> => (Number.isFinite(Math.expm1(u)) ? Math.expm1(u) : NUM_ERROR);

/** The lift pB / pA − 1's equal-tailed interval at `level`. Both ends come from a lower tail (the upper end as
 *  the arms swapped), since the upper tail's integrand piles up where A's density is singular at 0. */
export function liftInterval(a: BetaShape, b: BetaShape, level: number, quadrature: BetaQuadrature): Read<[number, number]> {
  const tail = (1 - level) / 2;
  const lower = logRatioQuantile(a, b, tail, quadrature);
  if (isSpreadsheetErrorValue(lower)) return lower;
  const swappedLower = logRatioQuantile(b, a, tail, quadrature);
  if (isSpreadsheetErrorValue(swappedLower)) return swappedLower;
  const ends = allRead([liftOf(lower), liftOf(-swappedLower)]);
  return isSpreadsheetErrorValue(ends) ? ends : [ends[0] ?? 0, ends[1] ?? 0];
}
