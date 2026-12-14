/**
 * The Jacobian of a vector function by differences within a box, to second order either way: central where both
 * sides have room for the step, else the three-point one-sided formula toward the room the box leaves. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import type { VariableBound } from "./linear-program-math";
import type { Matrix } from "./matrix-math";
import type { Read } from "./table-args";

export type VectorValues = (x: number[]) => Read<number[]>;

const DIFFERENCE_STEP = Math.cbrt(Number.EPSILON);

const moved = (x: number[], index: number, offset: number): number[] => x.map((entry, position) => (position === index ? entry + offset : entry));

const finite = (values: Read<number[]>): Read<number[]> => (isSpreadsheetErrorValue(values) || values.every(Number.isFinite) ? values : NUM_ERROR);

/** The first error among `reads`, or each read's values. */
function readAll(reads: Read<number[]>[]): Read<number[][]> {
  const failed = reads.find(isSpreadsheetErrorValue);
  return failed ?? reads.filter((read): read is number[] => !isSpreadsheetErrorValue(read));
}

/** f's partials along coordinate `index`: f's error at a step, or #NUM! for a value that is not finite. */
function column(f: VectorValues, x: number[], value: number[], index: number, side: VariableBound): Read<number[]> {
  const at = x[index] ?? 0;
  const [below, above] = [at - side.lower, side.upper - at];
  const standard = DIFFERENCE_STEP * Math.max(1, Math.abs(at));
  const [central, oneSided] = [Math.min(standard, below, above), Math.min(standard, Math.max(below, above) / 2)];
  if (central > 0 && central >= oneSided) {
    const both = readAll([finite(f(moved(x, index, central))), finite(f(moved(x, index, -central)))]);
    if (isSpreadsheetErrorValue(both)) return both;
    const [ahead, behind] = both;
    return (ahead ?? []).map((entry, row) => (entry - (behind?.[row] ?? 0)) / (2 * central));
  }
  if (!(oneSided > 0)) return value.map(() => 0);
  const h = above >= below ? oneSided : -oneSided;
  const both = readAll([finite(f(moved(x, index, h))), finite(f(moved(x, index, 2 * h)))]);
  if (isSpreadsheetErrorValue(both)) return both;
  const [near, far] = both;
  return (near ?? []).map((entry, row) => (4 * entry - (far?.[row] ?? 0) - 3 * (value[row] ?? 0)) / (2 * h));
}

/** ∂fᵢ/∂xₖ as rows i and columns k; f's error at a step, or #NUM! for a value there that is not finite. */
export function differencedJacobian(f: VectorValues, x: number[], value: number[], box: VariableBound[]): Read<Matrix> {
  const columns = readAll(x.map((_, index) => column(f, x, value, index, box[index] ?? { lower: -Infinity, upper: Infinity })));
  if (isSpreadsheetErrorValue(columns)) return columns;
  return value.map((_, row) => columns.map((entries) => entries[row] ?? 0));
}
