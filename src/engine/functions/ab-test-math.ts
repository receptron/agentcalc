/**
 * Two arms' beta posteriors compared: the probability that B's rate is the higher, the expected loss of
 * choosing B, and the equal-tailed interval of the lift pB / pA − 1. The probability is the exact finite
 * sum when an α is whole and small enough and the arms' βs have a finite sum (a small answer summed over A's α
 * excepted), else a quadrature; the loss and the lift's distribution are one-dimensional quadratures over A's
 * density, by the `BetaQuadrature` the caller picks for the counts. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { meanOf, pointAtX, type BetaQuadrature, type BetaShape } from "./beta-quadrature-math";
import { exactBBeatsA } from "./ab-test-exact-sum-math";
import { brentRoot } from "./brent-math";
import { allRead, type Read } from "./table-args";

// The exact sum runs over the whole shape's terms; past this many, the quadrature is used instead.
export const EXACT_TERMS = 10000;
// The lift's search runs over u = ln(1 + lift); the bracket's half-width doubles from the first (on the log ratio's
// scale) until it holds the root, the last past where e^u overflows, so a heavy-tailed posterior's quantile is still bracketed.
const FIRST_HALF_WIDTH = 1;
const BRACKET_DOUBLINGS = 11;
// The quantile's tolerance, relative to the log ratio's spread where that spread is below 1.
const ROOT_TOLERANCE = 1e-13;
// Brent stops once half its bracket is below half its tolerance; below a few of the smallest double that half rounds
// to 0 and the search runs out of iterations instead.
const SMALLEST_TOLERANCE = 4 * Number.MIN_VALUE;
const toleranceOn = (scale: number): number => Math.max(ROOT_TOLERANCE * scale, SMALLEST_TOLERANCE);
// The least magnitude a root is sought down to on its log scale.
const SMALLEST_LOG_MAGNITUDE = Math.log(Number.MIN_VALUE);

const summable = (shape: BetaShape): boolean => Number.isInteger(shape.alpha) && shape.alpha <= EXACT_TERMS;
// Each term's ln B(αA + i, βA + βB) needs the two βs' sum, which can pass the largest double.
const sumsBetas = (a: BetaShape, b: BetaShape): boolean => Number.isFinite(a.beta + b.beta);

/** P(pB > pA) by the quadrature ∫ f_A(x) P(pB > x) dx, whatever the shapes; its rounding is kept inside [0, 1] as the exact sum's is. */
export const quadratureBBeatsA = (a: BetaShape, b: BetaShape, quadrature: BetaQuadrature): number =>
  Math.min(1, Math.max(0, quadrature.overBetaUpperTail(a, b)));

// 1 − s magnifies s's relative rounding by s/(1 − s): at most threefold while the answer is at least this; below it the
// quadrature holds the tail better.
const SMALLEST_SUBTRACTED_ANSWER = 1 / 4;

/** P(pB > pA) where only A's α is summable: 1 minus the exact sum over A's while that is at least a quarter, else the
 *  quadrature, since 1 minus a sum near 1 holds a small tail only to the sum's absolute rounding. Where the quadrature
 *  cannot place an arm, 1 minus the sum still answers. */
function mirroredBBeatsA(a: BetaShape, b: BetaShape, quadrature: BetaQuadrature): number {
  const complement = 1 - exactBBeatsA(b, a);
  if (complement >= SMALLEST_SUBTRACTED_ANSWER) return complement;
  const tail = quadratureBBeatsA(a, b, quadrature);
  return Number.isNaN(tail) ? complement : tail;
}

/** P(pB > pA): the exact sum when either α is whole and within EXACT_TERMS and βA + βB is finite (`mirroredBBeatsA`
 *  for A's), else the quadrature. */
export function probabilityBBetter(a: BetaShape, b: BetaShape, quadrature: BetaQuadrature): number {
  if (sumsBetas(a, b) && summable(b)) return exactBBeatsA(a, b);
  if (sumsBetas(a, b) && summable(a)) return mirroredBBeatsA(a, b, quadrature);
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
    return (
      quadrature.overBeta(
        a,
        b,
        (point) => {
          const scaled = quadrature.scaledPoint(point, u);
          return scaled ? quadrature.cdfAt(scaled, b) : 1;
        },
        u,
      ) - p
    );
  };
}

/** Whether two samples of the distribution lie on either side of its target; a NaN or infinite one is no evidence. */
const changesSign = (low: number, high: number): boolean => Number.isFinite(low) && Number.isFinite(high) && Math.sign(low) !== Math.sign(high);

/** The bracket [lower, upper] about ln(E[pB] / E[pA]) where `f` changes sign, its half-width doubled each time from
 *  `first`; null when it never does. */
function bracketed(f: (u: number) => number, centre: number, first: number): [number, number] | null {
  const doublings = BRACKET_DOUBLINGS + Math.ceil(-Math.log2(first));
  // From the log of `first`: 2 ** index alone overflows before the product does.
  const width = Array.from({ length: doublings }, (_, index) => 2 ** (Math.log2(first) + index)).find((span) =>
    changesSign(f(centre - span), f(centre + span)),
  );
  return width === undefined ? null : [centre - width, centre + width];
}

/** About the spread of ln p for p ~ Beta(α, β): its variance ψ′(α) − ψ′(α + β) is near (1 − mean)/α for a large α,
 *  taken from β/(α + β) so it neither cancels nor rounds away beside a mean near 1, and divided root by root so no
 *  quotient underflows before the spread does. */
const logSpreadOf = ({ alpha, beta }: BetaShape): number => Math.sqrt(beta) / Math.sqrt(alpha + beta) / Math.sqrt(alpha);

/** The scale the quantile is sought on: the log ratio's spread, up to 1, so an interval far narrower than 1 is
 *  bracketed and found to digits of its own width (never 0, so the bracket's doublings stay finite). */
const rootScale = (a: BetaShape, b: BetaShape): number => Math.max(Number.MIN_VALUE, Math.min(1, Math.hypot(logSpreadOf(a), logSpreadOf(b))));

/** The side of 0 the increasing distribution puts its root on: 0 for a root at 0, NaN where f(0) is no number. */
function sideOfZero(f: (u: number) => number): number {
  const atZero = f(0);
  if (!Number.isFinite(atZero)) return Number.NaN;
  return atZero === 0 ? 0 : -Math.sign(atZero);
}

/** Whether the distribution crosses its target between 0 and the smallest double on the root's side. */
const crossesBelowSmallest = (f: (u: number) => number, sign: number): boolean => changesSign(f(sign * Number.MIN_VALUE), f(0));

/** The root on `sign`'s side, searched over ln|u| from `lowLog` up to ln of `magnitude`: 0 where it lies closer to 0
 *  than the smallest double, `#NUM!` where neither finds it. */
function rootOnLogMagnitude(f: (u: number) => number, sign: number, lowLog: number, magnitude: number): Read<number> {
  const found = brentRoot((s) => f(sign * Math.exp(s)), lowLog, Math.log(magnitude), ROOT_TOLERANCE);
  if (!isSpreadsheetErrorValue(found)) return sign * Math.exp(found);
  return lowLog === SMALLEST_LOG_MAGNITUDE && crossesBelowSmallest(f, sign) ? 0 : NUM_ERROR;
}

/** `root`, found to `tolerance`, sought again relative to itself where that tolerance is coarse beside it (a tail of a
 *  shape below 1 holds the quantile far inside the spread): over ln|u| within the tolerance, where the distribution
 *  is smooth across the many decades it may span. A quantile below the smallest double is 0, within that double; the
 *  estimate stands where no other sign change is found. */
function refinedRoot(f: (u: number) => number, root: number, tolerance: number): number {
  if (tolerance <= ROOT_TOLERANCE * Math.abs(root)) return root;
  const sign = Math.abs(root) > tolerance ? Math.sign(root) : sideOfZero(f);
  if (sign === 0) return 0;
  if (Number.isNaN(sign)) return root;
  const low = Math.abs(root) > tolerance ? Math.log(Math.abs(root) - tolerance) : SMALLEST_LOG_MAGNITUDE;
  const found = rootOnLogMagnitude(f, sign, low, Math.abs(root) + tolerance);
  return isSpreadsheetErrorValue(found) ? root : found;
}

/** A root the search over u could not settle in a bracket about 0: sought over ln|u| on the side f(0) puts it. */
function rootAcrossZero(f: (u: number) => number, [lower, upper]: [number, number]): Read<number> {
  const sign = lower < 0 && upper > 0 ? sideOfZero(f) : Number.NaN;
  if (sign === 0) return 0;
  return Number.isNaN(sign) ? NUM_ERROR : rootOnLogMagnitude(f, sign, SMALLEST_LOG_MAGNITUDE, sign < 0 ? -lower : upper);
}

/** The log ratio ln pB − ln pA's lower `tail` quantile. */
function logRatioQuantile(a: BetaShape, b: BetaShape, tail: number, quadrature: BetaQuadrature): Read<number> {
  const f = logRatioBelow(a, b, tail, quadrature);
  const scale = rootScale(a, b);
  const bracket = bracketed(f, Math.log(meanOf(b) / meanOf(a)), FIRST_HALF_WIDTH * scale);
  if (!bracket) return NUM_ERROR;
  const tolerance = toleranceOn(scale);
  const root = brentRoot(f, bracket[0], bracket[1], tolerance);
  return isSpreadsheetErrorValue(root) ? rootAcrossZero(f, bracket) : refinedRoot(f, root, tolerance);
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
  // An arm too narrow to place can make its quadrature cross away from the quantile; ends out of order are no answer.
  if (lower > -swappedLower) return NUM_ERROR;
  const ends = allRead([liftOf(lower), liftOf(-swappedLower)]);
  return isSpreadsheetErrorValue(ends) ? ends : [ends[0] ?? 0, ends[1] ?? 0];
}
