/** When scipy's least-distance step cannot resolve its denominator. Pure. */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { exactDot } from "./exact-residual-math";
import { factorTimes, type LdlFactor } from "./ldl-factor-math";
import type { VariableBound } from "./linear-program-math";
import { subproblemStep, type HeldSide, type Step, type SubproblemInput } from "./slsqp-subproblem-math";

// scipy's ldp divides by fac = 1 − hᵀy, exactly 1/(1 + ‖z‖²) for z the least-distance solution, and stops with mode 4
// where (1 + fac) − 1 is not positive; its dot product and NNLS round hᵀy by a few ε for each coordinate, of the
// larger of 1 and the terms' absolute sum, which can cancel.
const DENOMINATOR_ROUNDING_SHARE = 4 * Number.EPSILON;

/** Whether fac for a least-distance solution of squared norm `distanceSquared`, over `coordinates`, lies within the
 *  rounding that can take scipy's computed fac to 0, with `dualSpread` the absolute sum of the terms of hᵀy: scipy can
 *  then stop with mode 4 before any step. */
export function isLeastDistanceUnresolved(distanceSquared: number, coordinates: number, dualSpread = 0): boolean {
  // A distance or spread that is not a number cannot show the denominator resolved; a rounded negative distance is 0.
  if (Number.isNaN(distanceSquared) || Number.isNaN(dualSpread)) return true;
  const fac = 1 / (1 + Math.max(distanceSquared, 0));
  return fac <= DENOMINATOR_ROUNDING_SHARE * (coordinates + 1) * Math.max(1, dualSpread);
}

// scipy's NNLS takes each least-distance column's norm unscaled by its own size; a column whose norm exceeds this share
// of the largest double can overflow it, or the reflector built on it.
const COLUMN_HEADROOM = 2 ** -16 * Number.MAX_VALUE;

const isFixed = (side: VariableBound | undefined): boolean => (side?.lower ?? -Infinity) >= (side?.upper ?? Infinity);

/** The coordinates the box leaves free: scipy drops fixed ones. */
export const freeCount = (box: readonly VariableBound[], coordinates: number): number =>
  Array.from({ length: coordinates }, (_, k) => box[k]).filter((side) => !isFixed(side)).length;

/** aᵀ·B·a as Σ Dᵢ·(Lᵀa)ᵢ², each entry of Lᵀa a single rounding, so no product with B can cancel it away. */
export function metricSquared(curvature: LdlFactor, a: readonly number[]): number {
  const column = (i: number): number[] => a.map((_, j) => (j === i ? 1 : j > i ? (curvature.lower[j]?.[i] ?? 0) : 0));
  return a.reduce((sum, _, i) => sum + (curvature.diagonal[i] ?? 0) * exactDot(column(i), a) ** 2, 0);
}

/** The step the equalities alone give, fixed coordinates held; undefined where they give none. */
function equalityOnlyStep(input: SubproblemInput, coordinates: number): number[] | undefined {
  const box = Array.from({ length: coordinates }, (_, k) => input.box[k]).map((side) => (side && isFixed(side) ? side : { lower: -Infinity, upper: Infinity }));
  const free = subproblemStep({ ...input, box, inequalityValues: [], inequalityGradients: [] });
  return isSpreadsheetErrorValue(free) || free.relaxation > 0 ? undefined : free.d;
}

/** ‖z‖² for scipy's least-distance problem: step d's distance, in B's metric, from the step the equalities alone give;
 *  not a number where the equalities alone give no step. */
export function leastDistanceSquared(input: SubproblemInput, d: readonly number[]): number {
  const reference = equalityOnlyStep(input, d.length);
  return reference
    ? metricSquared(
        input.curvature,
        d.map((entry, k) => entry - (reference[k] ?? 0)),
      )
    : Number.NaN;
}

/** The side d rests on, or the side the solve held where d stops a rounding inside it. */
const restingSide = (side: VariableBound, entry: number, held: HeldSide): number | undefined =>
  entry <= side.lower || held === "lower" ? side.lower : entry >= side.upper || held === "upper" ? side.upper : undefined;

/** Σ |hⱼ·λⱼ| over scipy's least-distance rows: hⱼ each row's value at the equality-only step, λⱼ its multiplier; the
 *  box's multipliers are what stationarity leaves, B·d + ∇f + Jᵀλ + Eᵀμ, on the sides d rests on or the solve held. */
export function dualSpread(input: SubproblemInput, step: Step): number {
  const reference = equalityOnlyStep(input, step.d.length);
  if (!reference) return Number.NaN;
  const rows = input.inequalityGradients.reduce(
    (sum, row, j) => sum + Math.abs((exactDot(row, reference) + (input.inequalityValues[j] ?? 0)) * (step.inequalityMultipliers[j] ?? 0)),
    0,
  );
  const residual = factorTimes(input.curvature, step.d).map(
    (entry, k) =>
      entry +
      (input.gradient[k] ?? 0) +
      input.inequalityGradients.reduce((sum, row, j) => sum + (row[k] ?? 0) * (step.inequalityMultipliers[j] ?? 0), 0) +
      input.equalityGradients.reduce((sum, row, i) => sum + (row[k] ?? 0) * (step.equalityMultipliers[i] ?? 0), 0),
  );
  const sides = step.d.reduce((sum, entry, k) => {
    const side = input.box[k];
    if (!side || isFixed(side)) return sum;
    const bound = restingSide(side, entry, step.heldSides?.[k]);
    return bound === undefined ? sum : sum + Math.abs((bound - (reference[k] ?? 0)) * (residual[k] ?? 0));
  }, 0);
  return rows + sides;
}

/** g·E⁻¹ for E = D^½·Lᵀ: an inequality row in the least-distance coordinates, by forward substitution through L. */
function throughFactor(curvature: LdlFactor, row: readonly number[]): number[] {
  const solved = row.reduce<number[]>(
    (done, entry, i) => [...done, entry - done.reduce((sum, value, j) => sum + (curvature.lower[i]?.[j] ?? 0) * value, 0)],
    [],
  );
  return solved.map((value, i) => value / Math.sqrt(curvature.diagonal[i] ?? 0));
}

/** E·x for E = D^½·Lᵀ: the step in the least-distance coordinates. */
const factorApplied = (curvature: LdlFactor, x: readonly number[]): number[] =>
  x.map((_, i) => Math.sqrt(curvature.diagonal[i] ?? 0) * x.reduce((sum, value, k) => (k >= i ? sum + (curvature.lower[k]?.[i] ?? 0) * value : sum), 0));

/** Whether |v| + ‖g‖·‖x‖ and |v| + ‖g·E⁻¹‖·‖E·x‖ are finite: they bound every partial sum of h = v + g·x however
 *  scipy's reduction rotates g and x, before or after lsi passes them through E, and however its BLAS orders the
 *  products, though the exact h can be small where a product overflowed. */
const isFormedFinite = (value: number, row: readonly number[], reference: readonly number[], curvature: LdlFactor): boolean =>
  Number.isFinite(Math.abs(value) + Math.hypot(...row) * Math.hypot(...reference)) &&
  Number.isFinite(Math.abs(value) + Math.hypot(...throughFactor(curvature, row)) * Math.hypot(...factorApplied(curvature, reference)));

/** Whether some inequality row's least-distance column [g·E⁻¹, h] has a norm above COLUMN_HEADROOM, or overflows as
 *  scipy forms h, h its value at the equality-only step: the full-space column, a stand-in for the one scipy forms
 *  after its equality reduction. */
export function isColumnUnrepresentable(input: SubproblemInput, reference: readonly number[]): boolean {
  return input.inequalityGradients.some((row, j) => {
    const given = input.inequalityValues[j] ?? 0;
    const value = exactDot(row, reference) + given;
    if (!isFormedFinite(given, row, reference, input.curvature)) return true;
    return !(Math.hypot(...throughFactor(input.curvature, row), value) <= COLUMN_HEADROOM);
  });
}

/** Whether scipy's least-distance step loses its denominator here, on its first attempt (status 4, then its retry,
 *  which MINIMIZE does not follow). */
export function isDenominatorLost(input: SubproblemInput, step: Step): boolean {
  const reference = equalityOnlyStep(input, step.d.length);
  if (reference && isColumnUnrepresentable(input, reference)) return true;
  const distanceSquared = leastDistanceSquared(input, step.d);
  const fac = 1 / (1 + Math.max(distanceSquared, 0));
  return isLeastDistanceUnresolved(distanceSquared, freeCount(input.box, step.d.length), fac * dualSpread(input, step));
}
