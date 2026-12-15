/**
 * SPLINEFEATURES' rules, as scikit-learn 1.10.0's `SplineTransformer(n_knots, degree)` fitted and applied
 * to the same table: uniform knots from each column's least to greatest value (numpy's linspace, taken over
 * all the columns at once), `degree` more knots either side at the outer spacing, and each value's B-spline
 * basis as scipy 1.18.1's `_find_interval` and `_deBoor_D` evaluate it with an identity coefficient matrix.
 */

import { fitsInSheet, MAX_TABLE_COLUMNS } from "../cellArray";
import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { linspaceColumns } from "./numpy-linspace-math";

export interface SplineOptions {
  knotCount: number;
  degree: number;
}

/** scikit-learn's least n_knots and least number of rows to fit on. */
const LEAST_KNOTS = 2;
const LEAST_ROWS = 2;

/** The splines each column answers: n_knots + degree - 1. */
export const splineCount = ({ knotCount, degree }: SplineOptions): number => knotCount + degree - 1;

/** Whether scikit-learn fits these options on `rows` complete rows of `features` columns, and the answer
 *  fits on a sheet `height` rows tall: n_knots a whole number from 2, degree one from 0, two rows or more. */
export function splineSettingsFit(options: SplineOptions, rows: number, features: number, height: number): true | SpreadsheetError {
  const { knotCount, degree } = options;
  if (!Number.isInteger(knotCount) || knotCount < LEAST_KNOTS || !Number.isInteger(degree) || degree < 0) return NUM_ERROR;
  if (rows < LEAST_ROWS || splineCount(options) > MAX_TABLE_COLUMNS) return NUM_ERROR;
  return fitsInSheet(height, features * splineCount(options)) ? true : NUM_ERROR;
}

const columnOf = (rows: readonly (readonly number[])[], column: number): number[] => rows.map((row) => row[column] ?? 0);
const least = (values: readonly number[]): number => values.reduce((low, value) => (value < low ? value : low));
const greatest = (values: readonly number[]): number => values.reduce((high, value) => (value > high ? value : high));

/** Each column's knots: the uniform base knots between its ends, with `degree` knots below and above. */
export function splineKnots(rows: readonly (readonly number[])[], { knotCount, degree }: SplineOptions): number[][] {
  const columns = Array.from({ length: rows[0]?.length ?? 0 }, (_at, column) => columnOf(rows, column));
  const base = linspaceColumns(columns.map(least), columns.map(greatest), knotCount);
  const [first = [], second = []] = base;
  const [last = [], beforeLast = []] = [base[knotCount - 1], base[knotCount - 2]];
  const lowSpacing = second.map((knot, column) => knot - (first[column] ?? 0));
  const highSpacing = last.map((knot, column) => knot - (beforeLast[column] ?? 0));
  const below = linspaceColumns(
    first.map((knot, column) => knot - degree * (lowSpacing[column] ?? 0)),
    first.map((knot, column) => knot - (lowSpacing[column] ?? 0)),
    degree,
  );
  const above = linspaceColumns(
    last.map((knot, column) => knot + (highSpacing[column] ?? 0)),
    last.map((knot, column) => knot + degree * (highSpacing[column] ?? 0)),
    degree,
  );
  return columns.map((_values, column) => [...below, ...base, ...above].map((row) => row[column] ?? 0));
}

/** scipy's `_find_interval`: the knot span holding x, searched from the previous span; -1 for NaN or
 *  outside the base knots, since the spline does not extrapolate. */
export function findInterval(knots: readonly number[], degree: number, x: number, previous: number): number {
  const last = knots.length - degree - 1;
  const knot = (at: number): number => knots[at] ?? Number.NaN;
  if (Number.isNaN(x) || x < knot(degree) || x > knot(last)) return -1;
  const span = { at: degree < previous && previous < last ? previous : degree };
  while (x < knot(span.at) && span.at !== degree) span.at -= 1;
  span.at += 1;
  while (x >= knot(span.at) && span.at !== last) span.at += 1;
  return span.at - 1;
}

/** One `_deBoor_D` pass of order `order` over the previous order's values `previous`. */
function deBoorStep(knots: readonly number[], x: number, span: number, previous: readonly number[], order: number): number[] {
  const values = [0, ...previous.slice(1)];
  Array.from({ length: order }, (_at, at) => at + 1).forEach((n) => {
    const [right, left] = [knots[span + n] ?? Number.NaN, knots[span + n - order] ?? Number.NaN];
    if (right === left) {
      values[n] = 0;
      return;
    }
    const weight = (previous[n - 1] ?? 0) / (right - left);
    values[n - 1] = (values[n - 1] ?? 0) + weight * (right - x);
    values[n] = weight * (x - left);
  });
  return values;
}

/** scipy's `_deBoor_D` with no derivative: the degree + 1 B-splines not zero on the span, lowest first. */
export function deBoor(knots: readonly number[], x: number, degree: number, span: number): number[] {
  const orders = Array.from({ length: degree }, (_at, at) => at + 1);
  return orders.reduce<number[]>((values, order) => deBoorStep(knots, x, span, values, order), [1]);
}

const filled = (count: number, value: number): number[] => Array.from({ length: count }, () => value);

/** scipy's sum for each spline: 0.0 plus each of the span's B-splines times its identity coefficient. */
function basisAt(knots: readonly number[], x: number, span: number, { degree, count }: { degree: number; count: number }): number[] {
  if (span < 0) return filled(count, Number.NaN);
  const values = deBoor(knots, x, degree, span);
  return Array.from({ length: count }, (_at, spline) => values.reduce((sum, value, at) => sum + (span + at - degree === spline ? 1 : 0) * value, 0));
}

/** One column's splines, row by row. Knots all equal answer zeros; a value outside the base knots (only
 *  when overflow made them NaN, as the fitted values lie between them) keeps scikit-learn's zeros. */
function splineColumn(values: readonly number[], knots: readonly number[], options: SplineOptions): number[][] {
  const { degree } = options;
  const count = splineCount(options);
  if (knots.every((knot) => knot === knots[0])) return values.map(() => filled(count, 0));
  const [low, high] = [knots[degree] ?? Number.NaN, knots[knots.length - degree - 1] ?? Number.NaN];
  const carried = { span: degree };
  return values.map((x) => {
    if (!(low <= x && x <= high)) return filled(count, 0);
    carried.span = findInterval(knots, degree, x, carried.span);
    return basisAt(knots, x, carried.span, { degree, count });
  });
}

/** Every column's splines side by side, column after column, for each row; NaN where scipy answers NaN. */
export function splineRows(rows: readonly (readonly number[])[], options: SplineOptions): number[][] {
  const knots = splineKnots(rows, options);
  const columns = knots.map((columnKnots, column) => splineColumn(columnOf(rows, column), columnKnots, options));
  return rows.map((_row, at) => columns.flatMap((column) => column[at] ?? []));
}
