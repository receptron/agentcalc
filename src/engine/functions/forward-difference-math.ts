/**
 * f's gradient by forward differences as scipy's SLSQP takes them (approx_derivative's "2-point" with an absolute
 * step): the same step means the same slope wherever f's higher derivatives are large. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { VariableBound } from "./linear-program-math";
import type { Matrix } from "./matrix-math";
import type { Read } from "./table-args";

// scipy's SLSQP `eps`, passed to approx_derivative as an absolute step.
export const SCIPY_STEP = Math.sqrt(Number.EPSILON);

/** scipy's step at `at`: √ε, or √ε of max(1, |at|) toward at's sign where √ε rounds away, then fitted to the box as
 *  _adjust_scheme_to_bounds fits a one-sided step: reversed where only the other side has room, else the whole room
 *  on the side with more. */
export function scipyStep(at: number, side: VariableBound): number {
  const away = at + SCIPY_STEP - at === 0 ? (at >= 0 ? 1 : -1) * SCIPY_STEP * Math.max(1, Math.abs(at)) : SCIPY_STEP;
  if (side.lower === -Infinity && side.upper === Infinity) return away;
  const [below, above] = [at - side.lower, side.upper - at];
  const outside = at + away < side.lower || at + away > side.upper;
  if (Math.abs(away) <= Math.max(below, above)) return outside ? -away : away;
  return above >= below ? above : -below;
}

/** One slope of f, and the width h it was differenced over (0 where the box leaves no room). */
interface Partial {
  slope: number;
  width: number;
}

/** (f(x + h·eₖ) − f(x)) / h with h the step that really lands, and where f is not finite there, the same step back
 *  inside the box (scipy would stop; one side of f's domain is enough for a slope). */
function partial(f: (x: number[]) => number, x: number[], value: number, index: number, side: VariableBound): Partial {
  const at = x[index] ?? 0;
  const slopeAlong = (step: number): Partial => {
    const target = Math.min(Math.max(at + step, side.lower), side.upper);
    const width = target - at;
    if (width === 0) return { slope: 0, width };
    return { slope: (f(x.map((entry, position) => (position === index ? target : entry))) - value) / width, width };
  };
  const step = scipyStep(at, side);
  const ahead = slopeAlong(step);
  return Number.isFinite(ahead.slope) ? ahead : slopeAlong(-step);
}

/** f's gradient and, per coordinate, the width its slope was differenced over. */
export interface DifferencedGradient {
  slopes: number[];
  widths: number[];
}

/** ∂f/∂xₖ for each k with its width; #NUM! where f is not finite on either side of a coordinate. */
export function differencedGradient(f: (x: number[]) => number, x: number[], value: number, box: VariableBound[]): DifferencedGradient | SpreadsheetError {
  const free = { lower: -Infinity, upper: Infinity };
  const partials = x.map((_, index) => partial(f, x, value, index, box[index] ?? free));
  const slopes = partials.map(({ slope }) => slope);
  return slopes.every(Number.isFinite) ? { slopes, widths: partials.map(({ width }) => width) } : NUM_ERROR;
}

/** ∂f/∂xₖ for each k; #NUM! where f is not finite on either side of a coordinate. */
export function forwardGradient(f: (x: number[]) => number, x: number[], value: number, box: VariableBound[]): number[] | SpreadsheetError {
  const differenced = differencedGradient(f, x, value, box);
  return isSpreadsheetErrorValue(differenced) ? differenced : differenced.slopes;
}

const FREE: VariableBound = { lower: -Infinity, upper: Infinity };

/** One column of g's Jacobian, and whether it was differenced behind because g failed ahead. */
interface Column {
  slopes: number[];
  fellBack: boolean;
}

/** Each of g's values differenced along coordinate k as `partial` differences f: ahead by scipy's step, and where g
 *  fails or is not finite there, the same step back; g's error, or #NUM!, where it fails on both sides or the box
 *  leaves no room behind. A coordinate the box fixes has no slope. */
function partials(g: (x: number[]) => Read<number[]>, x: number[], values: number[], index: number, side: VariableBound): Read<Column> {
  const at = x[index] ?? 0;
  if (!(side.lower < side.upper)) return { slopes: values.map(() => 0), fellBack: false };
  const slopesAlong = (step: number): Read<number[]> => {
    const target = Math.min(Math.max(at + step, side.lower), side.upper);
    const width = target - at;
    if (width === 0) return NUM_ERROR;
    const moved = g(x.map((entry, position) => (position === index ? target : entry)));
    if (isSpreadsheetErrorValue(moved)) return moved;
    const slopes = values.map((value, row) => ((moved[row] ?? Number.NaN) - value) / width);
    return slopes.every(Number.isFinite) ? slopes : NUM_ERROR;
  };
  const step = scipyStep(at, side);
  const ahead = slopesAlong(step);
  if (!isSpreadsheetErrorValue(ahead)) return { slopes: ahead, fellBack: false };
  const behind = slopesAlong(-step);
  if (!isSpreadsheetErrorValue(behind)) return { slopes: behind, fellBack: true };
  return Math.min(Math.max(at - step, side.lower), side.upper) === at ? ahead : behind;
}

/** g's Jacobian at x, and whether any column was differenced behind because g failed ahead. */
export interface ProbedJacobian {
  rows: Matrix;
  fellBack: boolean;
}

/** The Jacobian of g's values at x, one row per value, by scipy's forward differences. */
export function forwardJacobian(g: (x: number[]) => Read<number[]>, x: number[], values: number[], box: VariableBound[]): Read<ProbedJacobian> {
  const columns: Column[] = [];
  for (const index of x.keys()) {
    const column = partials(g, x, values, index, box[index] ?? FREE);
    if (isSpreadsheetErrorValue(column)) return column;
    columns.push(column);
  }
  return {
    rows: values.map((_, row) => columns.map((column) => column.slopes[row] ?? 0)),
    fellBack: columns.some((column) => column.fellBack),
  };
}
