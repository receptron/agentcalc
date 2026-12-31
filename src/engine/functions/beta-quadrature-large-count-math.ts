/**
 * ∫ f_A(x)·g(x) dx over a beta density A, for the A/B comparisons past ordinary counts (`isLargeCount`); below them
 * `beta-quadrature-math.ts` answers. A shape below SMOOTH_SHAPE is
 * integrated over t = logit(x): there the density, x^α (1 − x)^β / B(α, β), has neither the singularity
 * of a shape below 1 nor the cusp of one just above it, and decays exponentially. Larger shapes are
 * integrated over x while the density's spread there spans enough doubles to be resolved, or more than over t and
 * enough to be placed, and over t past that, with the density near the mean taken by Stirling's form so large shapes
 * do not cancel; over t, an arm too narrow for a double to place is integrated as before. g is handed the point with ln x and ln(1 − x) both kept exactly, since a shape
 * below 1 piles its mass within far less than a double's spacing of 0 or 1. Pure.
 */

import { FAR_LOGIT, upperTailPastFarLogit } from "./beta-far-tail-math";
import { betaMeanWithoutOverflow } from "./beta-mean-math";
import { betaDensity, largeShapeLogitDensity } from "./distribution-families-math";
import { exactLambda } from "./exactLambda";
import { isNearBetaMean } from "./largeShapeBeta";
import { integrate, integrateWidestFirst } from "./quadrature";
import {
  aroundLogit,
  belowCeilingLogits,
  DENSITY_ROUNDOFF,
  densityLogLift,
  interiorBreaks,
  keptSubnormal,
  logitBreaks,
  lossByDifference,
  meanOf,
  pastCeiling,
  PLACED_SPACINGS,
  placedSpacings,
  pointAtLogit,
  pointAtX,
  SMOOTH_SHAPE,
  RELATIVE_TOLERANCE,
  scaledPoint,
  sortedUnique,
  SPREADS,
  spreadOf,
  tailProductBreaks,
  takesX,
  type BetaQuadrature,
  type BetaShape,
  type UnitPoint,
} from "./beta-quadrature-math";
import { logBeta, regularizedBetaFromLogs, regularizedGammaLower, regularizedGammaUpper } from "./special-functions";

/** I_x(α, β) from ln x and ln(1 − x); a shape of 1 in closed form, 1 − (1 − x)^β or x^α, which the series loses when
 *  the other shape is huge. */
function regularizedAt(logX: number, logComplement: number, alpha: number, beta: number): number {
  if (alpha === 1) return -Math.expm1(beta * logComplement);
  if (beta === 1) return Math.exp(alpha * logX);
  if (isFarBeyondSquare(beta, alpha)) return regularizedGammaLower(alpha, -beta * logComplement);
  if (isFarBeyondSquare(alpha, beta)) return regularizedGammaUpper(beta, -alpha * logX);
  return regularizedBetaFromLogs(logX, logComplement, alpha, beta);
}

// Beside a shape β this far beyond α², Beta(α, β) is Gamma(α, 1/β) to a relative O(α²/β), below a double's spacing:
// I_x(α, β) is P(α, −β ln(1 − x)), which there is more accurate than the series: equal such arms answer 1/2 more closely.
const GAMMA_LIMIT_LOG_RATIO = 64 * Math.LN2;
// A small shape below 1 keeps the existing series, whose accuracy there is not established; the gamma functions do not reach a shape near 0.
const isFarBeyondSquare = (large: number, small: number): boolean => small >= 1 && Math.log(large) - 2 * Math.log(small) > GAMMA_LIMIT_LOG_RATIO;

/** P(X ≤ x) for X ~ shape. */
export const cdfAt = (point: UnitPoint, { alpha, beta }: BetaShape): number => regularizedAt(point.logX, point.logComplement, alpha, beta);
/** P(X > x) for X ~ shape. */
export const upperTailAt = (point: UnitPoint, { alpha, beta }: BetaShape): number => regularizedAt(point.logComplement, point.logX, beta, alpha);

/** The density of t = logit(x), x^α (1 − x)^β / B(α, β): near the mean of two large shapes, or everywhere where
 *  `stirling` is set, by Stirling's form, whose logarithms do not cancel as the terms here do. */
function logitDensity(point: UnitPoint, { alpha, beta }: BetaShape, normaliser: number, stirling: boolean): number {
  const lambda = exactLambda(alpha, beta, point.x, Math.exp(point.logComplement));
  if ((stirling && Number.isFinite(lambda)) || isNearBetaMean(alpha, beta, lambda)) return largeShapeLogitDensity(alpha, beta, lambda);
  return Math.exp(alpha * point.logX + beta * point.logComplement - normaliser);
}

/** The logit of x where e^u·x = y, from ln y, or none past 1. */
const logitBelowScaled = (logY: number, logScale: number): number[] => {
  const logX = logY - logScale;
  return logX < 0 ? [logX - Math.log(-Math.expm1(logX))] : [];
};

/** For a lift, where B scaled by e^u ends and turns, as logits from u and B's logits themselves: B's x breaks and its
 *  end, 1/e^u, round to 1 together once u is small, and the transition just below the end is lost with them. */
const scaledLogits = (b: BetaShape, logScale: number): number[] =>
  logScale === 0 ? [] : [0, ...aroundLogit(b).map((t) => pointAtLogit(t).logX)].flatMap((logY) => logitBelowScaled(logY, logScale));

// A result of 0 or below the smallest normal double may have lost its pieces to underflow, or its relative tolerance
// with it; with g lifted by this they are kept. A true zero stays 0.
const UNDERFLOW_LIFT = 2 ** 64;
const SMALLEST_NORMAL = 2 ** -1022;

/** ∫ A's density · g(point) over (0, 1); an answer of 0 or below the smallest normal is taken again with g lifted, with
 *  the same breaks. `peakBreaks`, for g B's upper tail, adds the product peak's (`productPeakBreaks`) and takes the part
 *  past FAR_LOGIT in closed form (`upperTailPastFarLogit`). */
function liftedOverBeta(a: BetaShape, b: BetaShape, g: (point: UnitPoint) => number, logScale: number, peakBreaks: boolean): number {
  const far = peakBreaks ? upperTailPastFarLogit(a, b) : null;
  const value = integratedOverBeta(a, b, g, logScale, peakBreaks, far);
  if (!(Math.abs(value) < SMALLEST_NORMAL)) return value;
  const liftedFar = far === null ? null : far * UNDERFLOW_LIFT;
  return integratedOverBeta(a, b, (point) => g(point) * UNDERFLOW_LIFT, logScale, peakBreaks, liftedFar) / UNDERFLOW_LIFT;
}

export const overBeta = (a: BetaShape, b: BetaShape, g: (point: UnitPoint) => number, logScale = 0): number => liftedOverBeta(a, b, g, logScale, false);

/** P(pB > pA) = ∫ A's density · P(pB > x): only here is the integrand the densities' product deep in both tails, so
 *  only here are the product peak's breaks and `tailProductBreaks` added. A loss or a distribution weights A's bulk, and the extra pieces
 *  only split their tolerance. */
export const overBetaUpperTail = (a: BetaShape, b: BetaShape): number => liftedOverBeta(a, b, (point) => upperTailAt(point, b), 0, true);

/** Arms whose means lie within this many of their summed spreads keep the product's peak among their own breaks. */
const APART_SPREADS = 3;

/** Breaks about where two near-normal arms' densities multiply to their peak, B's scaled by 1/scale: between two narrow
 *  arms far apart, B below A, that peak lies deep in both tails, inside one wide piece of either arm's own breaks. Arms closer
 *  than `APART_SPREADS` get none, as each extra piece also splits the adaptive tolerance and multiplies the work. */
function productPeakBreaks(a: BetaShape, b: BetaShape, scale: number): number[] {
  const armA = { mean: meanOf(a), spread: spreadOf(a) };
  const armB = { mean: meanOf(b) / scale, spread: spreadOf(b) / scale };
  // With B above A the integrand is A's own bulk times a g near its limit, and extra pieces only split the tolerance.
  if (!(armA.mean - armB.mean > APART_SPREADS * (armA.spread + armB.spread))) return [];
  // Weighted by the spreads' ratio rather than the variances, whose product underflows for arms of 1E100 trials.
  const [narrow, wide] = armA.spread <= armB.spread ? [armA, armB] : [armB, armA];
  const ratioSquared = (narrow.spread / wide.spread) ** 2;
  const peak = (narrow.mean + wide.mean * ratioSquared) / (1 + ratioSquared);
  const spread = narrow.spread / Math.sqrt(1 + ratioSquared);
  return SPREADS.map((k) => peak + k * spread).filter((x) => x > 0 && x < 1);
}

/** ∫ A's density · g(point) over (0, 1). Over t, an A too narrow to be placed (`PLACED_SPACINGS`) is integrated as
 *  before (`asBefore`). */
function integratedOverBeta(a: BetaShape, b: BetaShape, g: (point: UnitPoint) => number, logScale: number, peakBreaks: boolean, far: number | null): number {
  const scale = Math.exp(logScale);
  const interior = [...interiorBreaks(a, b, scale), ...(peakBreaks ? [...productPeakBreaks(a, b, scale), ...tailProductBreaks(a, b)] : [])];
  if (takesX(a)) {
    const integrand = (x: number): number => densityTimes(x, a, g);
    return integrate(integrand, sortedUnique([0, ...interior, 1]), RELATIVE_TOLERANCE);
  }
  const logLift = densityLogLift(a);
  const normaliser = logBeta(a.alpha, a.beta) - logLift;
  // Beside a huge shape the plain exponent rounds at β·ln α, noise P(pB > pA)'s pieces are halved on till the budget ends.
  const stirling = far !== null && Math.min(a.alpha, a.beta) >= SMOOTH_SHAPE;
  const integrand = (t: number): number => {
    const point = keptSubnormal(pointAtLogit(t));
    const density = logitDensity(point, a, normaliser, stirling);
    return density === 0 ? 0 : density * g(point);
  };
  // B's own logit breaks where the integrand is its distribution at x; scaled for a lift, its x breaks and its logit
  // breaks scaled from u.
  const reach = logScale === 0 ? [b] : [];
  const ceiling = far === null ? {} : { ceiling: FAR_LOGIT };
  const productLogits = far === null ? [] : belowCeilingLogits(a, b, reach);
  const breaks = logitBreaks(a, interior, logScale === 0 ? [a, b] : [a], { logits: [...scaledLogits(b, logScale), ...productLogits], reach, ...ceiling });
  // Only A, the variable, must be placed: a B narrower than a double's spacing is a step its breaks place to within A's
  // own placement, so its error is A's.
  if (breaks.length === 0) return Number.NaN;
  if (placedSpacings(a) >= PLACED_SPACINGS)
    return integratorOf(a, stirling)(integrand, breaks, RELATIVE_TOLERANCE, roundoffOf(a, far)) / Math.exp(logLift) + pastCeiling(breaks, far);
  // A shape whose sum overflowed has no spread to integrate across, as before or now.
  return spreadOf(a) > 0 ? asBefore(a, b, g, scale) : Number.NaN;
}

// Past it, on an A as narrow as equal arms at huge β, halving the widest piece first lands further off than depth first.
const WIDEST_FIRST_LARGEST_SHAPE = 100;

// Beside a huge shape B's own tail can still round past 50ε and spend the budget: up to the bound, widest pieces first.
const integratorOf = (a: BetaShape, stirling: boolean): typeof integrate =>
  stirling && Math.min(a.alpha, a.beta) <= WIDEST_FIRST_LARGEST_SHAPE ? integrateWidestFirst : integrate;

// P(pB > pA)'s e^E integrand rounds past QUADPACK's 50ε where A has a shape below `SMOOTH_SHAPE`, the shapes taken only over t.
const roundoffOf = (a: BetaShape, far: number | null): number | undefined =>
  far !== null && Math.min(a.alpha, a.beta) < SMOOTH_SHAPE ? DENSITY_ROUNDOFF : undefined;

/** The integral as taken before A was placed, over x. An unplaced A is a large shape, so only main's x branch is
 *  reached: a shape below `SMOOTH_SHAPE` has a logit spread wide enough to be placed. */
function asBefore(a: BetaShape, b: BetaShape, g: (point: UnitPoint) => number, scale: number): number {
  const interior = [...SPREADS.map((k) => meanOf(a) + k * spreadOf(a)), ...SPREADS.map((k) => (meanOf(b) + k * spreadOf(b)) / scale)].filter(
    (x) => x > 0 && x < 1,
  );
  const integrand = (x: number): number => densityTimes(x, a, g);
  return integrate(integrand, sortedUnique([0, ...interior, 1]), RELATIVE_TOLERANCE);
}

// g is not read where A's density is 0: there it may be NaN, from a tail nothing weights.
function densityTimes(x: number, a: BetaShape, g: (point: UnitPoint) => number): number {
  const density = x <= 0 || x >= 1 ? 0 : betaDensity(x, a.alpha, a.beta);
  return density === 0 ? 0 : density * g(pointAtX(x));
}

/** E[max(x − pB, 0)] = (1 − E[pB])·F_B′(x) − (1 − x)·F_B(x), B′ = Beta(αB, βB + 1). With B's mass near 1 the
 *  difference form cancels terms the size of x; these are the size of 1 − x. */
function lossByComplement(b: BetaShape): (point: UnitPoint) => number {
  const widened = { alpha: b.alpha, beta: b.beta + 1 };
  const complementMean = b.beta / (b.alpha + b.beta);
  return (point) => complementMean * cdfAt(point, widened) - Math.exp(point.logComplement) * cdfAt(point, b);
}

const HALF = 0.5;
// Each form cancels toward its own end: the complement's terms are each about x/2 near x = 0.
function conditionalLoss(b: BetaShape): (point: UnitPoint) => number {
  const difference = lossByDifference(cdfAt, b);
  if (!(meanOf(b) > HALF)) return difference;
  const complement = lossByComplement(b);
  return (point) => (point.x > HALF ? complement(point) : difference(point));
}

// max(pA − pB, 0) ≤ pA, so the loss is at most E[pA] ≤ 1; the quadrature's mass of A can run a few ulps past 1.
const lossCeiling = ({ alpha, beta }: BetaShape): number => betaMeanWithoutOverflow(alpha, beta);

// The large route keeps its loss as it was: its ceiling and conditional loss are measured in the arms' own orientation.

export const LARGE_COUNT_QUADRATURE: BetaQuadrature = {
  overBeta,
  overBetaUpperTail,
  cdfAt,
  upperTailAt,
  scaledPoint,
  conditionalLoss,
  lossCeiling,
  splitsLossAtHalf: false,
};
