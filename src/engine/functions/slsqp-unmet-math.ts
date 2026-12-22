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

/** A finite product or value as a mantissa near 1 and a power of two, so no product of two small numbers underflows. */
interface Split {
  mantissa: number;
  exponent: number;
}

const split = (value: number): Split => {
  const exponent = scaleExponent([value]);
  return { mantissa: timesPowerOfTwo(value, -exponent), exponent };
};

const product = (a: number, b: number): Split => {
  const [left, right] = [split(a), split(b)];
  return { mantissa: left.mantissa * right.mantissa, exponent: left.exponent + right.exponent };
};

/** The parts shifted by the one power of two that brings the largest near 1, and that power; undefined where every
 *  part is 0. A part far below the largest rounds away, but none underflows against another. */
function sharedShift(parts: readonly (Split | undefined)[]): { shifted: number[]; exponent: number } | undefined {
  const largest = parts.reduce((most, part) => (part && part.exponent > most ? part.exponent : most), -Infinity);
  if (largest === -Infinity) return undefined;
  return { shifted: parts.map((part) => (part ? timesPowerOfTwo(part.mantissa, part.exponent - largest) : 0)), exponent: largest };
}

const splitNonzero = (value: number): Split | undefined => (value === 0 ? undefined : split(value));

const productNonzero = (a: number, b: number): Split | undefined => (a === 0 || b === 0 ? undefined : product(a, b));

/** g + J·d for one row beside the rounding its terms allow, both in units of the shared shift, so neither the sum of
 *  the terms' sizes nor a product overflows or underflows; as computed where an input is not finite. */
function rowAtStep(value: number, gradient: number[], d: number[]): { residual: number; rounding: number } {
  const terms = [value, ...gradient.map((entry, k) => entry * (d[k] ?? 0))];
  const inputs = [value, ...gradient, ...d];
  const shift = inputs.every(Number.isFinite) ? sharedShift([splitNonzero(value), ...gradient.map((entry, k) => productNonzero(entry, d[k] ?? 0))]) : undefined;
  const [parts, floor] = shift ? [shift.shifted, timesPowerOfTwo(1, -shift.exponent)] : [terms, 1];
  const residual = parts.reduce((total, term) => total + term, 0);
  const rounding =
    MISS_ROUNDING *
    Number.EPSILON *
    Math.max(
      floor,
      parts.reduce((total, term) => total + Math.abs(term), 0),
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

/** v and the row's terms at the box's extreme end, all shifted by the power of two that brings the largest near 1, the
 *  products formed on mantissas first: a term far below the largest rounds away within the sum's rounding, but none
 *  underflows against another. The terms as computed where one is infinite. */
function scaledExtremes(value: number, gradient: number[], box: VariableBound[], sign: number): { value: number; terms: number[] } {
  const terms = extremeTerms(gradient, box, sign);
  if (!terms.every(Number.isFinite)) return { value, terms };
  const parts = gradient.map((entry, k) => {
    const side = box[k] ?? { lower: -Infinity, upper: Infinity };
    return productNonzero(entry, sign * entry > 0 ? side.lower : side.upper);
  });
  const shift = sharedShift([splitNonzero(value), ...parts]);
  return shift ? { value: shift.shifted[0] ?? 0, terms: shift.shifted.slice(1) } : { value, terms };
}

/** Whether a linearised row cannot be met anywhere in the box, however small its miss: the subproblem may accept such a
 *  miss within its own tolerance. */
export function rowOutOfReach(linearised: Linearised, box: VariableBound[]): boolean {
  const beyond = (value: number, gradient: number[], sign: number): boolean => {
    const row = scaledExtremes(value, gradient, box, sign);
    return provablyBeyond(row.value, row.terms, sign);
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
