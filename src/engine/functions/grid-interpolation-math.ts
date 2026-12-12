/**
 * The rules of INTERP2, as scipy.interpolate.RegularGridInterpolator answers them on a rectilinear grid: the x
 * values along the top, the y values down the side, the grid's values a row per y. "linear" is bilinear on the
 * cell holding the point, "nearest" the value at the nearest grid point (a point halfway goes to the lower
 * one), and "cubic" the tensor product of not-a-knot cubic splines, worked one axis at a time. A point outside
 * the grid is #N/A unless extrapolation is asked for (scipy's fill_value=None), when the edge cells, or the
 * end pieces of the splines, are extended. Pure.
 */

import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { splineAt } from "./interpolation-math";
import type { Matrix } from "./matrix-math";

export const GRID_METHODS = ["linear", "nearest", "cubic"] as const;
export type GridMethod = (typeof GRID_METHODS)[number];

export interface Grid {
  xs: readonly number[];
  ys: readonly number[];
  /** A row per y, a column per x. */
  values: Matrix;
}

// make_interp_spline of degree 3 needs this many points along each axis.
const FEWEST_FOR_CUBIC = 4;
const HALFWAY = 0.5;

const rising = (axis: readonly number[]): boolean => axis.every((value, i) => i === 0 || value > (axis[i - 1] ?? value));

/** Why the grid cannot be interpolated by `method`, or null: axes rising strictly, values a row per y and a
 *  column per x, four points along each axis for "cubic". */
export function gridError({ xs, ys, values }: Grid, method: GridMethod): SpreadsheetError | null {
  if (values.length !== ys.length || values.some((row) => row.length !== xs.length)) return NA_ERROR;
  if (!rising(xs) || !rising(ys)) return NUM_ERROR;
  return method === "cubic" && Math.min(xs.length, ys.length) < FEWEST_FOR_CUBIC ? NUM_ERROR : null;
}

const inside = (axis: readonly number[], value: number): boolean => value >= (axis[0] ?? 0) && value <= (axis.at(-1) ?? 0);

/** The cell along an axis, as scipy finds it: i is one less than the count of grid points below the value,
 *  clamped to 0 … length − 2 (so a point on a grid point takes the cell ending there, and a point past the
 *  ends the end cell), and t how far across the cell the value lies (below 0 or past 1 outside). */
function cellAlong(axis: readonly number[], value: number): { i: number; t: number } {
  if (axis.length < 2) return { i: 0, t: 0 };
  const below = axis.filter((point) => point < value).length;
  const i = Math.min(Math.max(below - 1, 0), axis.length - 2);
  const low = axis[i] ?? 0;
  return { i, t: (value - low) / ((axis[i + 1] ?? low) - low) };
}

const at = (values: Matrix, row: number, col: number): number => values[row]?.[col] ?? 0;

/** Bilinear on the cell holding (x, y), as scipy's linear method weighs the cell's four corners. */
function linearAt({ xs, ys, values }: Grid, x: number, y: number): number {
  const across = cellAlong(xs, x);
  const down = cellAlong(ys, y);
  const corners: [number, number, number][] = [
    [0, 0, (1 - down.t) * (1 - across.t)],
    [0, 1, (1 - down.t) * across.t],
    [1, 0, down.t * (1 - across.t)],
    [1, 1, down.t * across.t],
  ];
  return corners.reduce((sum, [dy, dx, weight]) => (weight === 0 ? sum : sum + weight * at(values, down.i + dy, across.i + dx)), 0);
}

/** The index of the nearest grid point along an axis, halfway going to the lower one. */
function nearestAlong(axis: readonly number[], value: number): number {
  const { i, t } = cellAlong(axis, value);
  return axis.length < 2 || t <= HALFWAY ? i : i + 1;
}

const nearestAt = ({ xs, ys, values }: Grid, x: number, y: number): number => at(values, nearestAlong(ys, y), nearestAlong(xs, x));

/** The tensor-product not-a-knot spline: each row's spline in x at x, then the spline in y through those. */
function cubicAt({ xs, ys, values }: Grid, x: number, y: number): number | SpreadsheetError {
  const column = values.map((row) => splineAt({ xs, ys: row }, x, "not-a-knot"));
  const failure = column.find(isSpreadsheetErrorValue);
  if (failure) return failure;
  return splineAt({ xs: ys, ys: column.filter((value): value is number => !isSpreadsheetErrorValue(value)) }, y, "not-a-knot");
}

/** INTERP2 at one point of a valid grid (gridError null): #N/A outside it unless `extrapolate`. */
export function gridValueAt(grid: Grid, x: number, y: number, method: GridMethod, extrapolate: boolean): number | SpreadsheetError {
  if (!extrapolate && !(inside(grid.xs, x) && inside(grid.ys, y))) return NA_ERROR;
  if (method === "nearest") return nearestAt(grid, x, y);
  const value = method === "linear" ? linearAt(grid, x, y) : cubicAt(grid, x, y);
  return isSpreadsheetErrorValue(value) || Number.isFinite(value) ? value : NUM_ERROR;
}
