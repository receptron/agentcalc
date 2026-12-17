/**
 * ∫ f_A(x)·g(x) dx over a beta density A, for the A/B comparisons. A shape below SMOOTH_SHAPE is
 * integrated over t = logit(x): there the density, x^α (1 − x)^β / B(α, β), has neither the singularity
 * of a shape below 1 nor the cusp of one just above it, and decays exponentially. Larger shapes are
 * integrated over x, where the density is smooth and computed without the cancellation its logit form
 * suffers when both shapes are large. g is handed the point with ln x and ln(1 − x) both kept exactly,
 * since a shape below 1 piles its mass within far less than a double's spacing of 0 or 1. Pure.
 */

import { betaDensity } from "./distribution-families-math";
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
const RELATIVE_TOLERANCE = 1e-12;
const SPREADS = [-40, -12, -6, -3, -1, 0, 1, 3, 6, 12, 40];
// At or above this, (1 − x)^(β−1) and x^(α−1) are twice differentiable at the ends and the integral is taken over x.
const SMOOTH_SHAPE = 3;
// Over t, the density falls as e^(αt) below and e^(−βt) above: this many e-folds of the smaller shape below 1 bound the tails.
const TAIL_E_FOLDS = 45;
// Over x a spread narrower than this many doubles' spacing is not resolved, so such a density is integrated over t.
const RESOLVED_SPACINGS = 2 ** 20;

export const meanOf = ({ alpha, beta }: BetaShape): number => alpha / (alpha + beta);
const spreadOf = ({ alpha, beta }: BetaShape): number => Math.sqrt((alpha * beta) / ((alpha + beta) ** 2 * (alpha + beta + 1)));
const log1pExp = (v: number): number => (v > 0 ? v + Math.log1p(Math.exp(-v)) : Math.log1p(Math.exp(v)));

const pointAtX = (x: number): UnitPoint => ({ x, logX: Math.log(x), logComplement: Math.log1p(-x) });
const pointAtLogit = (t: number): UnitPoint => ({ x: 1 / (1 + Math.exp(-t)), logX: -log1pExp(-t), logComplement: -log1pExp(t) });

/** I_x(α, β) from ln x and ln(1 − x); a shape of 1 in closed form, 1 − (1 − x)^β or x^α, which the series loses when
 *  the other shape is huge. */
function regularizedAt(logX: number, logComplement: number, alpha: number, beta: number): number {
  if (alpha === 1) return -Math.expm1(beta * logComplement);
  if (beta === 1) return Math.exp(alpha * logX);
  return regularizedBetaFromLogs(logX, logComplement, alpha, beta);
}

/** P(X ≤ x) for X ~ shape. */
export const cdfAt = (point: UnitPoint, { alpha, beta }: BetaShape): number => regularizedAt(point.logX, point.logComplement, alpha, beta);
/** P(X > x) for X ~ shape. */
export const upperTailAt = (point: UnitPoint, { alpha, beta }: BetaShape): number => regularizedAt(point.logComplement, point.logX, beta, alpha);

/** The point e^u·x, or null past 1. */
export function scaledPoint(point: UnitPoint, u: number): UnitPoint | null {
  const logX = u + point.logX;
  return logX >= 0 ? null : { x: Math.exp(logX), logX, logComplement: Math.log(-Math.expm1(logX)) };
}

/** Where the pieces break over x: each shape's mean and spreads about it (B's scaled by 1/scale), within (0, 1). */
function interiorBreaks(a: BetaShape, b: BetaShape, scale: number): number[] {
  const around = (shape: BetaShape, factor: number): number[] => SPREADS.map((k) => (meanOf(shape) + k * spreadOf(shape)) / factor);
  return [...around(a, 1), ...around(b, scale)].filter((x) => x > 0 && x < 1);
}

const sortedUnique = (values: number[]): number[] => [...new Set(values)].toSorted((x, y) => x - y);

/** Breaks over t: the interior breaks' logits, and doubling steps from A's centre out to each tail's bound; none when a
 *  tail's bound is past the largest double (a shape too small for its tail to be integrated). */
function logitBreaks(a: BetaShape, interior: readonly number[]): number[] {
  // ln(α/β), the logit of the mean, taken from the shapes: 1 − mean can round to 0 when α is far larger than β.
  const centre = Math.log(a.alpha) - Math.log(a.beta);
  const [low, high] = [centre - TAIL_E_FOLDS / Math.min(a.alpha, 1), centre + TAIL_E_FOLDS / Math.min(a.beta, 1)];
  if (!Number.isFinite(low) || !Number.isFinite(high)) return [];
  const steps = (end: number): number[] =>
    Array.from({ length: Math.ceil(Math.log2(Math.abs(end - centre))) + 1 }, (_, k) => centre + Math.sign(end - centre) * 2 ** k);
  const inside = [...interior.map((x) => Math.log(x / (1 - x))), ...steps(low), ...steps(high)].filter((t) => t > low && t < high);
  return sortedUnique([low, centre, ...inside, high]);
}

/** ∫ A's density · g(point) over (0, 1). */
export function overBeta(a: BetaShape, b: BetaShape, g: (point: UnitPoint) => number, scale = 1): number {
  const interior = interiorBreaks(a, b, scale);
  if (Math.min(a.alpha, a.beta) >= SMOOTH_SHAPE && spreadOf(a) >= RESOLVED_SPACINGS * Number.EPSILON) {
    const integrand = (x: number): number => (x <= 0 || x >= 1 ? 0 : betaDensity(x, a.alpha, a.beta) * g(pointAtX(x)));
    return integrate(integrand, sortedUnique([0, ...interior, 1]), RELATIVE_TOLERANCE);
  }
  const normaliser = logBeta(a.alpha, a.beta);
  const integrand = (t: number): number => {
    const point = pointAtLogit(t);
    const density = Math.exp(a.alpha * point.logX + a.beta * point.logComplement - normaliser);
    return density === 0 ? 0 : density * g(point);
  };
  const breaks = logitBreaks(a, interior);
  return breaks.length === 0 ? Number.NaN : integrate(integrand, breaks, RELATIVE_TOLERANCE);
}
