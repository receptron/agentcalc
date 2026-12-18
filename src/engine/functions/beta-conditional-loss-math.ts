/**
 * E[max(x − p, 0)] for p ~ Beta(α, β), the loss of choosing B when A's rate is x. Its usual form
 * x·I_x(α, β) − E[p]·I_x(α + 1, β) cancels below the mean; there it is summed as a series of positive terms. Pure.
 */

import { cdfAt, meanOf, type BetaShape, type UnitPoint } from "./beta-quadrature-math";
import { logBeta } from "./special-functions";

// The series' ratio is at most x / mean, so below this fraction of it the series is short; nearer, the difference cancels little.
const SERIES_REACH = 0.9;
const MAX_TERMS = 1000;

/** The loss at A's point: the series below the mean, the difference of distributions above it. */
export function conditionalLoss(b: BetaShape): (point: UnitPoint) => number {
  const raised = { alpha: b.alpha + 1, beta: b.beta };
  const difference = (point: UnitPoint): number => point.x * cdfAt(point, b) - meanOf(b) * cdfAt(point, raised);
  const normaliser = logBeta(b.alpha, b.beta);
  const reach = SERIES_REACH * meanOf(b);
  return (point) => (point.x < reach ? (lossBelowMean(point, b, normaliser) ?? difference(point)) : difference(point));
}

/** x^α (1 − x)^β / B(α, β) · Σ_{n≥1} xⁿ (α + β)_{n−1} / (α + 1)_{n−1} · (α + βn) / (α(α + β)(α + n)), or null when it
 *  does not converge within MAX_TERMS. Every term is positive. */
function lossBelowMean(point: UnitPoint, { alpha, beta }: BetaShape, normaliser: number): number | null {
  const state = { power: point.x, sum: 0, converged: false };
  for (let n = 1; n <= MAX_TERMS && !state.converged; n += 1) {
    const term = (state.power * (alpha + beta * n)) / (alpha + n);
    state.sum += term;
    state.converged = term <= state.sum * Number.EPSILON;
    state.power *= (point.x * (alpha + beta + n - 1)) / (alpha + n);
  }
  if (!state.converged) return null;
  return Math.exp(alpha * point.logX + beta * point.logComplement - normaliser + Math.log(state.sum / (alpha * (alpha + beta))));
}
