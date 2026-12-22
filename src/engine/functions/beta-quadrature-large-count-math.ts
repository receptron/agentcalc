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

import { betaMeanWithoutOverflow } from "./beta-mean-math";
import { betaDensity, largeShapeLogitDensity } from "./distribution-families-math";
import { exactLambda } from "./exactLambda";
import { isNearBetaMean } from "./largeShapeBeta";
import { integrate } from "./quadrature";
import {
  lossByDifference,
  meanOf,
  pointAtLogit,
  pointAtX,
  RELATIVE_TOLERANCE,
  SMOOTH_SHAPE,
  sortedUnique,
  SPREADS,
  TAIL_E_FOLDS,
  type BetaQuadrature,
  type BetaShape,
  type UnitPoint,
} from "./beta-quadrature-math";
import { logBeta, regularizedBetaFromLogs, regularizedGammaLower, regularizedGammaUpper } from "./special-functions";

// Over x a spread at least this many doubles' spacings at the mean is resolved; `takesX` says when a narrower one is.
const RESOLVED_SPACINGS = 2 ** 30;
// Over t a spread narrower than this many doubles' spacings about its centre is not placed closely enough for the
// quadrature's agreement: such an A is integrated by the method used before these placements (`asBefore`).
export const PLACED_SPACINGS = 2 ** 20;

// Each factor is taken apart, since the product αβ and (α + β)²(α + β + 1) overflow for huge shapes.
const spreadOf = ({ alpha, beta }: BetaShape): number => (Math.sqrt(alpha / (alpha + beta)) * Math.sqrt(beta / (alpha + beta))) / Math.sqrt(alpha + beta + 1);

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

/** The point e^u·x, or null past 1. */
export function scaledPoint(point: UnitPoint, u: number): UnitPoint | null {
  const logX = u + point.logX;
  if (logX >= 0) return null;
  // ln(1 − x): log1p keeps a tiny x, which 1 − x would round away; near 1, expm1 keeps the small complement.
  const logComplement = logX < -Math.LN2 ? Math.log1p(-Math.exp(logX)) : Math.log(-Math.expm1(logX));
  return { x: Math.exp(logX), logX, logComplement };
}

/** Where the pieces break over x: each shape's mean and spreads about it (B's scaled by 1/scale), and the scaled B's
 *  end, within (0, 1). */
function interiorBreaks(a: BetaShape, b: BetaShape, scale: number): number[] {
  const around = (shape: BetaShape, factor: number): number[] => SPREADS.map((k) => (meanOf(shape) + k * spreadOf(shape)) / factor);
  // A scaled B ends at x = 1/scale, where the integrand turns.
  return [...around(a, 1), ...around(b, scale), 1 / scale].filter((x) => x > 0 && x < 1);
}

/** The density of t = logit(x), x^α (1 − x)^β / B(α, β): near the mean of two large shapes by Stirling's form, whose
 *  logarithms do not cancel as the terms here do. */
function logitDensity(point: UnitPoint, { alpha, beta }: BetaShape, normaliser: number): number {
  const lambda = exactLambda(alpha, beta, point.x, Math.exp(point.logComplement));
  if (isNearBetaMean(alpha, beta, lambda)) return largeShapeLogitDensity(alpha, beta, lambda);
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

/** Breaks at a shape's logit spreads about its centre, which its x breaks lose once they round to 1. */
const aroundLogit = (shape: BetaShape): number[] => SPREADS.map((k) => logitCentreOf(shape) + k * logitSpreadOf(shape));

/** Breaks over t: the interior breaks' logits, `logits` as they are, each of `placedShapes` at its logit spreads, 0, and doubling steps from
 *  A's centre out to each tail's bound; none when a tail's bound is past the largest double (a shape too small for
 *  its tail to be integrated). Over t the density falls as e^{αt} below 0 and e^{−βt} above it, so each bound is
 *  measured from 0 and from B's placed spreads as well as from the centre: a shape below 1 puts its centre far out while its weighted integrand can still matter near t = 0. */
function logitBreaks(a: BetaShape, interior: readonly number[], placedShapes: readonly BetaShape[], logits: readonly number[]): number[] {
  const centre = logitCentreOf(a);
  // B's transition, where g turns, can lie past A's own tails: the weighted integrand then lives beyond it.
  const reach = placedShapes.slice(1).flatMap(aroundLogit).filter(Number.isFinite);
  const low = Math.min(centre, 0, ...reach) - TAIL_E_FOLDS / Math.min(a.alpha, 1);
  const high = Math.max(centre, 0, ...reach) + TAIL_E_FOLDS / Math.min(a.beta, 1);
  if (!Number.isFinite(low) || !Number.isFinite(high)) return [];
  const around = placedShapes.flatMap(aroundLogit);
  const steps = (end: number): number[] =>
    Array.from({ length: Math.ceil(Math.log2(Math.abs(end - centre))) + 1 }, (_, k) => centre + Math.sign(end - centre) * 2 ** k);
  const inside = [0, ...interior.map((x) => Math.log(x / (1 - x))), ...logits, ...around, ...steps(low), ...steps(high)].filter((t) => t > low && t < high);
  return sortedUnique([low, centre, ...inside, high]);
}

// ln(α/β), the logit of the mean, taken from the shapes: 1 − mean can round to 0 when α is far larger than β.
const logitCentreOf = ({ alpha, beta }: BetaShape): number => Math.log(alpha) - Math.log(beta);
// The density's curvature scale over t about the centre: for large shapes, its spread as a near-normal density.
const logitSpreadOf = ({ alpha, beta }: BetaShape): number => Math.sqrt(1 / alpha + 1 / beta);

/** How many doubles' spacings a shape's logit spread spans about its centre: a point t, and x from it, is placed to
 *  ε·max(|t|, 1). */
const placedSpacings = (shape: BetaShape): number => logitSpreadOf(shape) / (Number.EPSILON * Math.max(Math.abs(logitCentreOf(shape)), 1));

/** How many doubles' spacings a shape's spread spans in x about its mean: x is placed to ε·x. */
const placedSpacingsInX = (shape: BetaShape): number => spreadOf(shape) / (meanOf(shape) * Number.EPSILON);

/** Whether A is integrated over x: a smooth shape whose spread in x is resolved, or spans more doubles than over t and
 *  enough to be placed, which a small mean's does by about |ln mean|. */
function takesX(a: BetaShape): boolean {
  if (Math.min(a.alpha, a.beta) < SMOOTH_SHAPE || !(spreadOf(a) > 0)) return false;
  const inX = placedSpacingsInX(a);
  return inX >= RESOLVED_SPACINGS || (inX >= PLACED_SPACINGS && inX > placedSpacings(a));
}

// A result of 0 or below the smallest normal double may have lost its pieces to underflow, or its relative tolerance
// with it; with g lifted by this they are kept. A true zero stays 0.
const UNDERFLOW_LIFT = 2 ** 64;
const SMALLEST_NORMAL = 2 ** -1022;

// Past t ≈ −709.8, 1 + e^(−t) overflows and x reads 0 though ln x is kept; a subnormal x is still a double from it.
const keptSubnormal = (point: UnitPoint): UnitPoint => (point.x > 0 ? point : { ...point, x: Math.exp(point.logX) });

/** ∫ A's density · g(point) over (0, 1); an answer of 0 or below the smallest normal is taken again with g lifted. */
export function overBeta(a: BetaShape, b: BetaShape, g: (point: UnitPoint) => number, logScale = 0): number {
  const value = integratedOverBeta(a, b, g, logScale);
  if (!(Math.abs(value) < SMALLEST_NORMAL)) return value;
  return integratedOverBeta(a, b, (point) => g(point) * UNDERFLOW_LIFT, logScale) / UNDERFLOW_LIFT;
}

/** ∫ A's density · g(point) over (0, 1). Over t, an A too narrow to be placed (`PLACED_SPACINGS`) is integrated as
 *  before (`asBefore`). */
function integratedOverBeta(a: BetaShape, b: BetaShape, g: (point: UnitPoint) => number, logScale: number): number {
  const scale = Math.exp(logScale);
  const interior = interiorBreaks(a, b, scale);
  if (takesX(a)) {
    const integrand = (x: number): number => densityTimes(x, a, g);
    return integrate(integrand, sortedUnique([0, ...interior, 1]), RELATIVE_TOLERANCE);
  }
  const normaliser = logBeta(a.alpha, a.beta);
  const integrand = (t: number): number => {
    const point = keptSubnormal(pointAtLogit(t));
    const density = logitDensity(point, a, normaliser);
    return density === 0 ? 0 : density * g(point);
  };
  // B's own logit breaks where the integrand is its distribution at x; scaled for a lift, its x breaks and its logit
  // breaks scaled from u.
  const breaks = logitBreaks(a, interior, logScale === 0 ? [a, b] : [a], scaledLogits(b, logScale));
  // Only A, the variable, must be placed: a B narrower than a double's spacing is a step its breaks place to within A's
  // own placement, so its error is A's.
  if (breaks.length === 0) return Number.NaN;
  if (placedSpacings(a) >= PLACED_SPACINGS) return integrate(integrand, breaks, RELATIVE_TOLERANCE);
  // A shape whose sum overflowed has no spread to integrate across, as before or now.
  return spreadOf(a) > 0 ? asBefore(a, b, g, scale) : Number.NaN;
}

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

export const LARGE_COUNT_QUADRATURE: BetaQuadrature = { overBeta, cdfAt, upperTailAt, scaledPoint, conditionalLoss, lossCeiling };
