/** When SLSQP's linearised rows count as unmeetable. Pure. */

import type { VariableBound } from "./linear-program-math";
import type { Linearised } from "./slsqp-subproblem-math";

// The relaxed subproblem leaving δ this close to 1 makes no progress toward the constraints: they cannot be met.
const RELAXATION_STUCK = 1e-6;

/** Whether the relaxed subproblem's δ says the rows cannot be met from here. With linear rows alone that is δ near 1
 *  at a point that misses a row, as before. With a constraint LAMBDA it is any δ above 0, at any point: the
 *  subproblem answers δ = 0 wherever it meets the rows unrelaxed, and a relaxed step follows only a differenced slope,
 *  which can carry the search to a point where its stopping tests pass short of the minimum. */
export const isLinearisationUnmet = (relaxation: number, lambdaRows: boolean, feasible: boolean): boolean =>
  lambdaRows ? relaxation > 0 : !feasible && relaxation >= 1 - RELAXATION_STUCK;

// A linearised row's value at the step may miss by this many units of the last place of max(1, its terms' size) and
// still count met: the subproblem meets rows to its own rounding, absolute near 0.
const MISS_ROUNDING = 1024;

const clippedStep = (d: number[], box: VariableBound[]): number[] =>
  d.map((entry, k) => Math.min(Math.max(entry, box[k]?.lower ?? -Infinity), box[k]?.upper ?? Infinity));

/** g + J·d for one row beside the rounding its terms allow. */
function rowAtStep(value: number, gradient: number[], d: number[]): { residual: number; rounding: number } {
  const terms = [value, ...gradient.map((entry, k) => entry * (d[k] ?? 0))];
  const residual = terms.reduce((total, term) => total + term, 0);
  const rounding =
    MISS_ROUNDING *
    Number.EPSILON *
    Math.max(
      1,
      terms.reduce((total, term) => total + Math.abs(term), 0),
    );
  return { residual, rounding };
}

/** Whether the step, held in the box as the search will take it, leaves a linearised row unmet beyond rounding: the
 *  subproblem can accept a miss within its own tolerance where δ = 0, and a step past a differenced row's crossing
 *  can then stop the search short of the minimum. */
export function stepMissesLinearisation(linearised: Linearised, d: number[], box: VariableBound[]): boolean {
  const step = clippedStep(d, box);
  const inequalities = linearised.inequalityValues.map((value, row) => rowAtStep(value, linearised.inequalityGradients[row] ?? [], step));
  const equalities = linearised.equalityValues.map((value, row) => rowAtStep(value, linearised.equalityGradients[row] ?? [], step));
  return inequalities.some((row) => row.residual > row.rounding) || equalities.some((row) => Math.abs(row.residual) > row.rounding);
}
