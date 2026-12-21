/**
 * Whether a point meets a linear row, judged in the row's own terms: how far the row's sum passes its right side,
 * against `tolerance` times the larger of its right side and the size of its products, plus (when asked) the error the
 * point's values and the right side may carry. No other row's size enters. The row is divided by its largest
 * coefficient or right side before any product is formed, and the products by their largest before they are summed,
 * so finite inputs do not overflow; a term that is still not finite cannot be judged and fails. Pure.
 */

import { SURE } from "./simplex-noise-math";
import type { LinearRow } from "./simplex-math";

/** A point and, for each value, its error bound. */
export interface NoisyPoint {
  x: readonly number[];
  noise: readonly number[];
}

/** The row's excess at a point and what it may miss by, in the row's own units. */
export interface RowMiss {
  excess: number;
  allowance: number;
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
const largest = (values: readonly number[]): number => values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);

/** How far the row's sum passes its rhs in the row's direction, 0 when met. */
function excessOf(op: LinearRow["op"], over: number): number {
  if (op === "<=") return Math.max(0, over);
  if (op === ">=") return Math.max(0, -over);
  return Math.abs(over);
}

/** A right side no finite point can pass: +∞ on a `<=` row, −∞ on a `>=` row. */
const isOpenSide = (row: LinearRow): boolean => (row.op === "<=" && row.rhs === Infinity) || (row.op === ">=" && row.rhs === -Infinity);

/** The row divided by its largest coefficient or right side, so no product with a finite value can overflow. */
function unitRow(row: LinearRow): { coefficients: number[]; rhs: number; rhsNoise: number } {
  const scale = largest([...row.coefficients, row.rhs]);
  const by = scale === 0 ? 1 : scale;
  return { coefficients: row.coefficients.map((value) => value / by), rhs: row.rhs / by, rhsNoise: (row.rhsNoise ?? 0) / by };
}

/** The row's excess at the point and what it may miss by, in units of its largest term; null when a term is not finite. */
export function rowMiss(row: LinearRow, point: NoisyPoint, tolerance: number): RowMiss | null {
  const unit = unitRow(row);
  const products = unit.coefficients.map((coefficient, at) => coefficient * (point.x[at] ?? 0));
  const errors = [...unit.coefficients.map((coefficient, at) => Math.abs(coefficient) * (point.noise[at] ?? 0)), unit.rhsNoise];
  if (![...products, ...errors].every(Number.isFinite)) return null;
  if (isOpenSide(row)) return { excess: 0, allowance: 0 };
  if (!Number.isFinite(unit.rhs)) return null;
  const size = largest([...products, unit.rhs]);
  if (size === 0) return { excess: 0, allowance: 0 };
  const shares = products.map((value) => value / size);
  const allowance = tolerance * Math.max(Math.abs(unit.rhs / size), sum(shares.map(Math.abs))) + SURE * sum(errors.map((value) => value / size));
  return { excess: excessOf(row.op, sum(shares) - unit.rhs / size), allowance };
}

/** Whether the point, whose values carry the error bounds in it, meets the row in its own terms. */
export function meetsRow(row: LinearRow, point: NoisyPoint, tolerance: number): boolean {
  const miss = rowMiss(row, point, tolerance);
  return miss !== null && miss.excess <= miss.allowance;
}

/** Whether the point meets every row, each in its own terms. */
export const meetsEveryRow = (rows: readonly LinearRow[], point: NoisyPoint, tolerance: number): boolean =>
  rows.every((row) => meetsRow(row, point, tolerance));

/** The same rows and point with every error bound set to 0: the row test with no allowance for rounding. */
export const meetsEveryRowExactly = (rows: readonly LinearRow[], x: readonly number[], tolerance: number): boolean =>
  meetsEveryRow(
    rows.map((row) => ({ coefficients: row.coefficients, op: row.op, rhs: row.rhs })),
    { x, noise: [] },
    tolerance,
  );

/** The simplex's former acceptance: phase one's total infeasibility within `tolerance` of the largest |rhs|, at least 1. */
export const totalWithinSlack = (total: number, rows: readonly LinearRow[], tolerance: number): boolean =>
  total <= tolerance * Math.max(1, ...rows.map((row) => Math.abs(row.rhs)));

/** Whether the point holds the row as an equality within `tolerance` of the row's own size, with no allowance for rounding. */
export const isTight = (row: LinearRow, x: readonly number[], tolerance: number): boolean =>
  meetsRow({ coefficients: row.coefficients, op: "=", rhs: row.rhs }, { x, noise: [] }, tolerance);

/** Whether no value is below 0 by more than `tolerance` and SURE times its error bound. */
export const isNonNegative = (point: NoisyPoint, tolerance: number): boolean =>
  point.x.every((value, at) => value >= -(tolerance + SURE * (point.noise[at] ?? 0)));

/** Whether a simplex point counts as feasible: no value below 0 past its rounding, and every row met within its
 *  tolerance alone, or else, where the former total test also accepts it, every row met once each value's and right
 *  side's rounding is allowed. Rounding never admits a point the former test refuses. */
export const isFeasibleEnd = (rows: readonly LinearRow[], point: NoisyPoint, total: number, tolerance: number): boolean =>
  isNonNegative(point, tolerance) &&
  (meetsEveryRowExactly(rows, point.x, tolerance) || (totalWithinSlack(total, rows, tolerance) && meetsEveryRow(rows, point, tolerance)));
