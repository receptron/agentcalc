/**
 * ∫ f_A(x)·g(x) dx over a beta density A, for the A/B comparisons. A shape below SMOOTH_SHAPE is
 * integrated over t = logit(x): there the density, x^α (1 − x)^β / B(α, β), has neither the singularity
 * of a shape below 1 nor the cusp of one just above it, and decays exponentially. Larger shapes are
 * integrated over x, where the density is smooth and computed without the cancellation its logit form
 * suffers when both shapes are large. g is handed the point with ln x and ln(1 − x) both kept exactly,
 * since a shape below 1 piles its mass within far less than a double's spacing of 0 or 1. Pure.
 */

import { betaDensity } from "./distribution-families-math";
import { lossBelowMean } from "./beta-loss-series-math";
import { liftedIntegral } from "./lifted-integral-math";
import { integrate } from "./quadrature";
import { logBeta, regularizedBetaFromLogs } from "./special-functions";

export interface BetaShape {
  alpha: number;
  beta: number;
}

/** A point of (0, 1) with its logarithm and its complement's, each accurate on its own. */
export interface UnitPoint {
  x: number;
  logX: number;
  logComplement: number;
}

// The quadrature's relative tolerance, and the spreads (in standard deviations) where its pieces break.
export const RELATIVE_TOLERANCE = 1e-12;
// A density e^E carries E's rounding, ε·|E|, which for E in the hundreds is past QUADPACK's 50ε: a piece whose rules
// agree to the answer's own relative tolerance is settled, rather than halved on that noise until the budget runs out.
const DENSITY_ROUNDOFF = RELATIVE_TOLERANCE;
export const SPREADS = [-40, -12, -6, -3, -1, 0, 1, 3, 6, 12, 40];
// At or above this, (1 − x)^(β−1) and x^(α−1) are twice differentiable at the ends and the integral is taken over x.
export const SMOOTH_SHAPE = 3;
// Over t, the density falls as e^(αt) below and e^(−βt) above: this many e-folds of the smaller shape below 1 bound the tails.
export const TAIL_E_FOLDS = 45;

export const meanOf = ({ alpha, beta }: BetaShape): number => alpha / (alpha + beta);
// Each factor is taken apart, since the product αβ and (α + β)²(α + β + 1) overflow for huge shapes.
const spreadOf = ({ alpha, beta }: BetaShape): number => (Math.sqrt(alpha / (alpha + beta)) * Math.sqrt(beta / (alpha + beta))) / Math.sqrt(alpha + beta + 1);
const log1pExp = (v: number): number => (v > 0 ? v + Math.log1p(Math.exp(-v)) : Math.log1p(Math.exp(v)));

export const pointAtX = (x: number): UnitPoint => ({ x, logX: Math.log(x), logComplement: Math.log1p(-x) });
export const pointAtLogit = (t: number): UnitPoint => ({ x: 1 / (1 + Math.exp(-t)), logX: -log1pExp(-t), logComplement: -log1pExp(t) });

/** P(X ≤ x) for X ~ shape. */
export const cdfAt = (point: UnitPoint, { alpha, beta }: BetaShape): number => regularizedBetaFromLogs(point.logX, point.logComplement, alpha, beta);
/** P(X > x) for X ~ shape. */
export const upperTailAt = (point: UnitPoint, { alpha, beta }: BetaShape): number => regularizedBetaFromLogs(point.logComplement, point.logX, beta, alpha);

/** The point e^u·x, or null past 1. */
export function scaledPoint(point: UnitPoint, u: number): UnitPoint | null {
  const logX = u + point.logX;
  if (logX >= 0) return null;
  // ln(1 − x): log1p keeps a tiny x, which 1 − x would round away; near 1, expm1 keeps the small complement.
  const logComplement = logX < -Math.LN2 ? Math.log1p(-Math.exp(logX)) : Math.log(-Math.expm1(logX));
  return { x: Math.exp(logX), logX, logComplement };
}

/** Where the pieces break over x: each shape's mean and spreads about it (B's scaled by 1/scale), within (0, 1). */
function interiorBreaks(a: BetaShape, b: BetaShape, scale: number): number[] {
  const around = (shape: BetaShape, factor: number): number[] => SPREADS.map((k) => (meanOf(shape) + k * spreadOf(shape)) / factor);
  return [...around(a, 1), ...around(b, scale)].filter((x) => x > 0 && x < 1);
}

export const sortedUnique = (values: number[]): number[] => [...new Set(values)].toSorted((x, y) => x - y);

// ln(α/β), the logit of the mean, taken from the shapes: 1 − mean rounds to 0 when β is far below α.
const logitCentreOf = ({ alpha, beta }: BetaShape): number => Math.log(alpha) - Math.log(beta);

/** Breaks over t: the interior breaks' logits, 0, and doubling steps from A's centre out to each tail's bound; none
 *  when a bound is past the largest double. Each bound is measured from 0 as well as from the centre: a shape far
 *  below 1 puts its centre far out while the weighted integrand can still matter near t = 0. */
function logitBreaks(a: BetaShape, interior: readonly number[]): number[] {
  const centre = logitCentreOf(a);
  const low = Math.min(centre, 0) - TAIL_E_FOLDS / Math.min(a.alpha, 1);
  const high = Math.max(centre, 0) + TAIL_E_FOLDS / Math.min(a.beta, 1);
  if (!Number.isFinite(low) || !Number.isFinite(high)) return [];
  const steps = (end: number): number[] =>
    Array.from({ length: Math.ceil(Math.log2(Math.abs(end - centre))) + 1 }, (_, k) => centre + Math.sign(end - centre) * 2 ** k);
  const inside = [0, ...interior.map((x) => Math.log(x / (1 - x))), ...steps(low), ...steps(high)].filter((t) => t > low && t < high);
  return sortedUnique([low, centre, ...inside, high]);
}

// An arm whose shapes sum past the largest double has no mean or spread to place breaks by.
const summable = ({ alpha, beta }: BetaShape): boolean => Number.isFinite(alpha + beta);

/** ∫ A's density · g(point) over (0, 1), an answer far below 1 taken again lifted (`liftedIntegral`); NaN where an
 *  arm's shapes overflow their sum or A's tail lies past the largest double over t, which no point can hold. */
export function overBeta(a: BetaShape, b: BetaShape, g: (point: UnitPoint) => number, scale = 1): number {
  if (!summable(a) || !summable(b)) return Number.NaN;
  return liftedIntegral((lift) => integratedOverBeta(a, b, lift === 1 ? g : (point) => g(point) * lift, scale));
}

/** ∫ A's density · g(point) over (0, 1): over x for a smooth A, else over t. */
function integratedOverBeta(a: BetaShape, b: BetaShape, g: (point: UnitPoint) => number, scale: number): number {
  const interior = interiorBreaks(a, b, scale);
  if (Math.min(a.alpha, a.beta) >= SMOOTH_SHAPE) {
    const integrand = (x: number): number => (x <= 0 || x >= 1 ? 0 : betaDensity(x, a.alpha, a.beta) * g(pointAtX(x)));
    return integrate(integrand, sortedUnique([0, ...interior, 1]), RELATIVE_TOLERANCE, DENSITY_ROUNDOFF);
  }
  const breaks = logitBreaks(a, interior);
  if (breaks.length === 0) return Number.NaN;
  const normaliser = logBeta(a.alpha, a.beta);
  const integrand = (t: number): number => {
    const point = pointAtLogit(t);
    const density = Math.exp(a.alpha * point.logX + a.beta * point.logComplement - normaliser);
    return density === 0 ? 0 : density * g(point);
  };
  return integrate(integrand, breaks, RELATIVE_TOLERANCE, DENSITY_ROUNDOFF);
}

/** E[max(x − pB, 0)] at A's point x by `cdf`: x·F_B(x) − E[pB]·F_B⁺(x), B⁺ = Beta(αB + 1, βB). */
export function lossByDifference(cdf: (point: UnitPoint, shape: BetaShape) => number, b: BetaShape): (point: UnitPoint) => number {
  const raised = { alpha: b.alpha + 1, beta: b.beta };
  return (point) => point.x * cdf(point, b) - meanOf(b) * cdf(point, raised);
}

/** The reads the A/B comparisons take from a quadrature, so ordinary and large counts can each pick theirs. */
export interface BetaQuadrature {
  overBeta: (a: BetaShape, b: BetaShape, g: (point: UnitPoint) => number, scale?: number) => number;
  cdfAt: (point: UnitPoint, shape: BetaShape) => number;
  upperTailAt: (point: UnitPoint, shape: BetaShape) => number;
  scaledPoint: (point: UnitPoint, u: number) => UnitPoint | null;
  /** E[max(x − pB, 0)] at A's point x. */
  conditionalLoss: (b: BetaShape) => (point: UnitPoint) => number;
  /** The most a finite expected loss of choosing B can be beside A. */
  lossCeiling: (a: BetaShape) => number;
}

export const ORDINARY_COUNT_QUADRATURE: BetaQuadrature = {
  overBeta,
  cdfAt,
  upperTailAt,
  scaledPoint,
  conditionalLoss: (b) => {
    const difference = lossByDifference(cdfAt, b);
    return (point) => lossBelowMean(point, b) ?? difference(point);
  },
  lossCeiling: () => Number.POSITIVE_INFINITY,
};
