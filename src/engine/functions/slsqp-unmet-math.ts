/** When SLSQP's linearised rows count as unmeetable. Pure. */

import { scaleExponent } from "./equilibration";
import type { VariableBound } from "./linear-program-math";
import { timesPowerOfTwo } from "./scaledNumber";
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

/** One row's terms at the end of the box where they are least (most with `sign` −1): Σ Jₖ·dₖ over the box, a zero
 *  entry contributing nothing whatever its bound. */
const extremeTerms = (gradient: number[], box: VariableBound[], sign: number): number[] =>
  gradient.map((entry, k) => {
    if (entry === 0) return 0;
    const side = box[k] ?? { lower: -Infinity, upper: Infinity };
    return sign * Math.min(sign * entry * side.lower, sign * entry * side.upper);
  });

/** Whether v + Σ terms provably stays above 0 (below with `sign` −1): beyond the rounding of a sum of these terms. */
function provablyBeyond(value: number, terms: number[], sign: number): boolean {
  const all = [value, ...terms];
  const total = all.reduce((sum, term) => sum + term, 0);
  const rounding = all.length * Number.EPSILON * all.reduce((sum, term) => sum + Math.abs(term), 0);
  return sign * total > rounding;
}

interface ScaledRow {
  value: number;
  gradient: number[];
  box: VariableBound[];
}

/** The row with its gradient and the box each shifted by a power of two to a largest entry near 1, and its value by
 *  both, so no product Jₖ·dₖ underflows; the row as given where a shifted value would leave the doubles. */
function scaledRow(value: number, gradient: number[], box: VariableBound[]): ScaledRow {
  const sides = box.flatMap((side) => [side.lower, side.upper].filter(Number.isFinite));
  const [a, b] = [-scaleExponent(gradient), -scaleExponent(sides)];
  const shifted = timesPowerOfTwo(value, a + b);
  if (!Number.isFinite(shifted) || (shifted === 0 && value !== 0)) return { value, gradient, box };
  return {
    value: shifted,
    gradient: gradient.map((entry) => timesPowerOfTwo(entry, a)),
    box: box.map((side) => ({ lower: timesPowerOfTwo(side.lower, b), upper: timesPowerOfTwo(side.upper, b) })),
  };
}

/** Whether a linearised row cannot be met anywhere in the box, however small its miss: the subproblem may accept such a
 *  miss within its own tolerance. */
export function rowOutOfReach(linearised: Linearised, box: VariableBound[]): boolean {
  const beyond = (value: number, gradient: number[], sign: number): boolean => {
    const row = scaledRow(value, gradient, box);
    return provablyBeyond(row.value, extremeTerms(row.gradient, row.box, sign), sign);
  };
  const below = (value: number, gradient: number[]): boolean => beyond(value, gradient, 1);
  const above = (value: number, gradient: number[]): boolean => beyond(value, gradient, -1);
  const inequality = linearised.inequalityValues.some((value, row) => below(value, linearised.inequalityGradients[row] ?? []));
  const equality = linearised.equalityValues.some((value, row) => {
    const gradient = linearised.equalityGradients[row] ?? [];
    return below(value, gradient) || above(value, gradient);
  });
  return inequality || equality;
}
