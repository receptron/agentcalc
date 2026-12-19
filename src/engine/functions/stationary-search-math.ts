/**
 * A minimum within a box that counts as settled only where the projected gradient is within gtol. projectedBfgs runs
 * first, with the given stop rule. Where it ends elsewhere (a stall, a failed line search, its budgets), rounds of a
 * coordinate search on the value alone, each followed by projectedBfgs again from its best point, take over. They
 * stop at a stationary point, or when a round lowers nothing or the rounds' evaluations run out: a best-effort exit,
 * at the best value seen. Pure.
 */

import { coordinateSweep, type EvaluationBudget, type Probed } from "./coordinate-search-math";
import type { Box } from "./nelder-mead-math";
import { isStationary, projectedBfgs, type StopRule, type ValueAndGradient } from "./projected-bfgs-math";

export interface StationarySearchResult extends Probed {
  stationary: boolean;
}

// Value calls the coordinate rounds may spend in all, past projectedBfgs's own budgets.
export const COORDINATE_EVALUATIONS = 2000;

interface Polish {
  f: (x: number[]) => ValueAndGradient;
  box: Box;
  stop: StopRule;
  budget: EvaluationBudget;
}

/** From `best`, rounds of a coordinate sweep then projectedBfgs, while each lowers the value and the budget lasts. */
function polished(polish: Polish, best: Probed): StationarySearchResult {
  const { f, box, stop, budget } = polish;
  if (isStationary({ x: best.x, gradient: f(best.x).gradient }, box)) return { ...best, stationary: true };
  const swept = coordinateSweep((x) => f(x).value, box, budget, best);
  if (!(swept.value < best.value)) return { ...best, stationary: false };
  const again = projectedBfgs(f, swept.x, box, stop);
  return polished(polish, again.value < swept.value ? again : swept);
}

/** A local minimum of f from `start`, settled only at a stationary point, else the best point the searches reached. */
export function stationarySearch(f: (x: number[]) => ValueAndGradient, start: number[], box: Box, stop: StopRule): StationarySearchResult {
  const first = projectedBfgs(f, start, box, stop);
  const budget = { left: COORDINATE_EVALUATIONS };
  return polished({ f, box, stop, budget }, first);
}
