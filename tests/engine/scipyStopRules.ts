// scipy's L-BFGS-B stopping rules, re-checked from outside a search: gtol and ftol from the objective, the budget from
// the counts, and a failed line search by running a fresh one from the stop.

import type { Box } from "../../src/engine/functions/nelder-mead-math.ts";
import { freshStepFails, type ProjectedBfgsResult, type ValueAndGradient } from "../../src/engine/functions/projected-bfgs-math.ts";

// scipy's L-BFGS-B defaults: gtol on the projected gradient, and ftol, factr 1e7 times ε.
export const GRADIENT_TOLERANCE = 1e-5;
const DECREASE_TOLERANCE = 1e7 * Number.EPSILON;
// scipy's maxiter and maxfun, checked after each accepted step.
const MAX_ITERATIONS = 15000;
const MAX_EVALUATIONS = 15000;

/** One coordinate's share of scipy's projected gradient (projgr): a slope out of the box only as far as its bound. */
const slopeWithin = (at: number, slope: number, lower: number, upper: number): number =>
  Math.abs(slope < 0 ? Math.max(at - upper, slope) : Math.min(at - lower, slope));

/** scipy's projected gradient size at x. */
export const projectedSlope = (x: readonly number[], gradient: readonly number[], box: Box): number =>
  Math.max(0, ...gradient.map((slope, i) => slopeWithin(x[i] ?? 0, slope, box.lower[i] ?? -Infinity, box.upper[i] ?? Infinity)));

const isFtolStop = (stop: ProjectedBfgsResult): boolean =>
  stop.previousValue !== null && stop.previousValue - stop.value <= DECREASE_TOLERANCE * Math.max(Math.abs(stop.previousValue), Math.abs(stop.value), 1);

const budgetSpent = (stop: ProjectedBfgsResult): boolean => stop.iterations >= MAX_ITERATIONS || stop.evaluations > MAX_EVALUATIONS;

/** The budget as scipy checks it after the last accepted step: the line search that failed after it may run past maxfun. */
const budgetSpentBeforeLineSearch = (stop: ProjectedBfgsResult): boolean => stop.iterations >= MAX_ITERATIONS || stop.evaluationsAtLastStep > MAX_EVALUATIONS;

/** Whether a converged rule holds: settled, the budget unspent (it is checked first), and gtol or ftol at the stop. */
function convergedHolds(stop: ProjectedBfgsResult, slope: number): boolean {
  if (!stop.settled || budgetSpent(stop)) return false;
  return stop.stop === "gtol" ? slope <= GRADIENT_TOLERANCE : isFtolStop(stop);
}

/** Whether the stop came where the budget was last checked: after an accepted step, or at the start. Every stop but a
 *  failed line search does, since only that one evaluates past it. */
const atLastStep = (stop: ProjectedBfgsResult): boolean => stop.evaluations === stop.evaluationsAtLastStep;

/** Whether a failed line search holds: unsettled, within the budget as it stood at the last accepted step, that step
 *  past ftol (or the search would have stopped there), past gtol, and failing again when run fresh from the stop. */
function lineSearchHolds(stop: ProjectedBfgsResult, slope: number, objective: (x: number[]) => ValueAndGradient, box: Box): boolean {
  if (stop.settled || budgetSpentBeforeLineSearch(stop) || isFtolStop(stop)) return false;
  return slope > GRADIENT_TOLERANCE && freshStepFails(objective, [...stop.x], box, stop.iterations);
}

/** Whether the rule the stop reports holds there: gtol or ftol, the budget spent whatever the slope, each where the
 *  budget was last checked; or a failed line search (lineSearchHolds). */
export function ruleHolds(stop: ProjectedBfgsResult, objective: (x: number[]) => ValueAndGradient, box: Box): boolean {
  const slope = projectedSlope(stop.x, objective([...stop.x]).gradient, box);
  if (stop.stop === "line search") return lineSearchHolds(stop, slope, objective, box);
  if (!atLastStep(stop)) return false;
  if (stop.stop === "gtol" || stop.stop === "ftol") return convergedHolds(stop, slope);
  return !stop.settled && budgetSpent(stop);
}
