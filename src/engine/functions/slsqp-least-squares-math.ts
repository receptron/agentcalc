/**
 * scipy's rank test on SLSQP's least-squares factor E = D^½·Lᵀ (unscaled) over the free coordinates, restricted to the
 * directions the linearised equalities leave: lsi's |Rⱼⱼ| ≥ ε when there is any inequality (status 5), DGELSY's full
 * rank at √ε otherwise (status 7). Each of scipy's quantities is bounded by the restricted factor's singular values
 * (|Rⱼⱼ| ≥ σmin; DGELSY's incremental estimates within [σmin, σmax], as each is the norm of a realised vector), so the
 * test passes where σmin, less a rounding allowance, clears the threshold; any doubt is singular. Pure.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { scaleExponent } from "./equilibration";
import type { LdlFactor } from "./ldl-factor-math";
import type { VariableBound } from "./linear-program-math";
import type { Matrix } from "./matrix-math";
import { nullSpace } from "./quadratic-step-math";
import { timesPowerOfTwo } from "./scaledNumber";
import { singularValues } from "./svd-math";

/** lsi's absolute diagonal floor, epsmach in slsqp.c. */
const DIAGONAL_FLOOR = Number.EPSILON;
/** DGELSY's reciprocal condition threshold, √epsmach in slsqp.c. */
const RANK_THRESHOLD = 2 ** -26;
/** Rounding allowed per coordinate and unit of ‖E‖, for scipy's reduction and QR as well as these sweeps. */
const ROUNDING_SHARE = 64 * Number.EPSILON;

export interface LeastSquaresInput {
  curvature: LdlFactor;
  equalityGradients: Matrix;
  inequalityGradients: Matrix;
  box: VariableBound[];
}

const isFixed = (side: VariableBound | undefined): boolean => (side?.lower ?? -Infinity) >= (side?.upper ?? Infinity);

/** E = D^½·Lᵀ over the free columns; undefined where a pivot is negative or not finite. */
function factorColumns(curvature: LdlFactor, free: readonly number[]): Matrix | undefined {
  const { lower, diagonal } = curvature;
  if (!diagonal.every((pivot) => Number.isFinite(pivot) && pivot >= 0)) return undefined;
  return diagonal.map((pivot, i) => free.map((j) => Math.sqrt(pivot) * (j === i ? 1 : j > i ? (lower[j]?.[i] ?? 0) : 0)));
}

const frobenius = (matrix: Matrix): number => matrix.reduce((sum, row) => Math.hypot(sum, Math.hypot(...row)), 0);

const times = (a: Matrix, b: Matrix): Matrix => a.map((row) => (b[0] ?? []).map((_, c) => row.reduce((sum, entry, k) => sum + entry * (b[k]?.[c] ?? 0), 0)));

/** κ of the free equality rows, each scaled to unit length as Householder's rounding is relative to each row;
 *  Infinity where it cannot be measured. */
function equalityCondition(rows: Matrix): number {
  const scaled = rows.map((row) => {
    const length = Math.hypot(...row);
    return row.map((entry) => entry / length);
  });
  const values = singularValues(scaled);
  if (isSpreadsheetErrorValue(values)) return Infinity;
  return (values[0] ?? 0) / (values[values.length - 1] ?? 0);
}

/** Whether singular values, each within `allowance`, certainly clear the test: σmin ≥ ε with an inequality, else
 *  σmin ≥ √ε·σmax and positive (DGELSY's first pivot). */
function clears(values: readonly number[] | SpreadsheetError, allowance: number, bounded: boolean): boolean {
  if (isSpreadsheetErrorValue(values) || !(allowance < Infinity)) return false;
  const smallest = (values[values.length - 1] ?? 0) - allowance;
  return smallest > 0 && smallest >= (bounded ? DIAGONAL_FLOOR : RANK_THRESHOLD * ((values[0] ?? 0) + allowance));
}

/** Whether scipy's least-squares subproblem could stop with status 5 or 7 on this factor and these rows. Any
 *  orthonormal restriction of E has σmin and σmax within E's own, so E clearing the test settles it whatever basis
 *  scipy's reduction finds; otherwise the restriction is measured, allowing for the basis moving with the rows'
 *  condition. */
export function isLeastSquaresSingular(input: LeastSquaresInput): boolean {
  const free = input.curvature.diagonal.flatMap((_, k) => (isFixed(input.box[k]) ? [] : [k]));
  const equalities = input.equalityGradients.map((row) => free.map((k) => row[k] ?? 0));
  if (free.length === 0 || free.length <= equalities.length) return false;
  const factor = factorColumns(input.curvature, free);
  if (!factor) return true;
  const bounded = input.inequalityGradients.length > 0 || free.some((k) => Number.isFinite(input.box[k]?.lower) || Number.isFinite(input.box[k]?.upper));
  const rounding = ROUNDING_SHARE * (free.length + 1) * frobenius(factor);
  if (clears(singularValues(factor), rounding, bounded)) return false;
  if (equalities.length === 0) return true;
  // Each row is shifted near 1 first: the null space is the same, and the basis's reflectors cannot overflow.
  const shifted = equalities.map((row) => row.map((value) => timesPowerOfTwo(value, -scaleExponent(row))));
  const restricted = singularValues(times(factor, nullSpace(shifted, free.length)));
  return !clears(restricted, rounding * (1 + equalityCondition(equalities)), bounded);
}
