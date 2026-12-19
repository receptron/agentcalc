/**
 * A bounded coordinate search on the value alone, for a function whose gradient misleads a quasi-Newton search (its
 * rounding can swamp a small slope). Along each coordinate in turn it tries steps from the largest size down, either
 * way and clamped into the box, takes the first that lowers the value and doubles it while it goes on lowering. It
 * keeps the best point seen and stops when a step lowers nothing or its evaluations run out. Pure.
 */

import { clampedIntoBox } from "./box-step-math";
import type { Box } from "./nelder-mead-math";

export interface Probed {
  x: number[];
  value: number;
}

/** The value calls still allowed, shared by every step of a search. */
export interface EvaluationBudget {
  left: number;
}

// Step sizes in each coordinate from 1 down to 2⁻²⁰, halving: past that the search would only chase rounding.
export const LARGEST_STEP = 1;
export const SMALLEST_STEP = 2 ** -20;
export const SHRINK = 0.5;
const GROW = 2;
const DIRECTIONS = [-1, 1];

function probe(f: (x: number[]) => number, box: Box, budget: EvaluationBudget, from: Probed, i: number, step: number): Probed | null {
  const x = clampedIntoBox(
    from.x.map((value, j) => (j === i ? value + step : value)),
    box,
  );
  if (x[i] === from.x[i] || budget.left <= 0) return null;
  budget.left -= 1;
  return { x, value: f(x) };
}

/** From a step that lowered the value, the same step doubled again and again while it goes on lowering it. */
function extended(f: (x: number[]) => number, box: Box, budget: EvaluationBudget, reached: Probed, i: number, step: number): Probed {
  const further = probe(f, box, budget, reached, i, step * GROW);
  return further !== null && further.value < reached.value ? extended(f, box, budget, further, i, step * GROW) : reached;
}

/** The best point along coordinate i from `from`, at steps of `size` or less either way; `from` if none lowers it. */
function alongCoordinate(f: (x: number[]) => number, box: Box, budget: EvaluationBudget, from: Probed, i: number, size: number): Probed {
  if (size < SMALLEST_STEP) return from;
  const lowering = DIRECTIONS.reduce<Probed | null>((found, sign) => {
    if (found !== null) return found;
    const tried = probe(f, box, budget, from, i, sign * size);
    return tried !== null && tried.value < from.value ? extended(f, box, budget, tried, i, sign * size) : null;
  }, null);
  return lowering ?? alongCoordinate(f, box, budget, from, i, size * SHRINK);
}

/** One pass over every coordinate from `start`: the best point it reaches, `start` itself if no step lowers it. */
export const coordinateSweep = (f: (x: number[]) => number, box: Box, budget: EvaluationBudget, start: Probed): Probed =>
  start.x.reduce((best, _value, i) => alongCoordinate(f, box, budget, best, i, LARGEST_STEP), start);
