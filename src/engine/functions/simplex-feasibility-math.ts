/**
 * Whether a point meets a linear row, judged in the row's own terms: how far the row's sum passes its right side,
 * against `tolerance` times the largest of its right side, its products and the terms its bounds moved, plus the error the
 * point's values may carry. No other row's size enters. Products are formed as given; only where one
 * overflows is the row first divided by its largest coefficient or right side. The products are divided by their largest
 * before they are summed; a term that is still not finite cannot be judged and fails. Pure.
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
function unitRow(row: LinearRow): LinearRow {
  const scale = largest([...row.coefficients, row.rhs]);
  const by = scale === 0 ? 1 : scale;
  return { coefficients: row.coefficients.map((value) => value / by), op: row.op, rhs: row.rhs / by, shiftedSize: (row.shiftedSize ?? 0) / by };
}

interface RowTerms {
  products: number[];
  errors: number[];
  rhs: number;
  shifted: number;
}

/** The row's products at the point, their errors and its right side: as given when all are finite, else from the row
 *  divided by its largest coefficient or right side, where a tiny product may underflow but none overflows. */
function termsAt(row: LinearRow, point: NoisyPoint): RowTerms {
  const termsOf = (scaled: LinearRow): RowTerms => ({
    products: scaled.coefficients.map((coefficient, at) => coefficient * (point.x[at] ?? 0)),
    errors: scaled.coefficients.map((coefficient, at) => Math.abs(coefficient) * (point.noise[at] ?? 0)),
    rhs: scaled.rhs,
    shifted: scaled.shiftedSize ?? 0,
  });
  const given = termsOf(row);
  return [...given.products, ...given.errors].every(Number.isFinite) ? given : termsOf(unitRow(row));
}

const NO_MISS: RowMiss = { excess: 0, allowance: 0 };

/** The row's excess at the point and what it may miss by, in units of its largest term; null when a term is not finite. */
export function rowMiss(row: LinearRow, point: NoisyPoint, tolerance: number): RowMiss | null {
  const { products, errors, rhs, shifted } = termsAt(row, point);
  if (![...products, ...errors].every(Number.isFinite)) return null;
  if (isOpenSide(row)) return NO_MISS;
  if (!Number.isFinite(rhs)) return null;
  const size = largest([...products, rhs, shifted]);
  if (size === 0) return NO_MISS;
  const shares = products.map((value) => value / size);
  const stated = Math.max(Math.abs(rhs / size), sum(shares.map(Math.abs)), shifted / size);
  const allowance = tolerance * stated + SURE * sum(errors.map((value) => value / size));
  return { excess: excessOf(row.op, sum(shares) - rhs / size), allowance };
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
  meetsEveryRow(rows, { x, noise: [] }, tolerance);

/** The simplex's former acceptance: phase one's total infeasibility within `tolerance` of the largest |rhs|, at least 1. */
export const totalWithinSlack = (total: number, rows: readonly LinearRow[], tolerance: number): boolean =>
  total <= tolerance * Math.max(1, ...rows.map((row) => Math.abs(row.rhs)));

/** Whether no value is below 0 by more than `tolerance` and SURE times its error bound. */
export const isNonNegative = (point: NoisyPoint, tolerance: number): boolean =>
  point.x.every((value, at) => value >= -(tolerance + SURE * (point.noise[at] ?? 0)));

/** Whether a simplex point counts as feasible: no value below 0 past its rounding, and every row met within its
 *  tolerance alone, or else, where the former total test also accepts it, every row met once each value's rounding is
 *  allowed. Rounding never admits a point the former test refuses. */
export const isFeasibleEnd = (rows: readonly LinearRow[], point: NoisyPoint, total: number, tolerance: number): boolean =>
  isNonNegative(point, tolerance) &&
  (meetsEveryRowExactly(rows, point.x, tolerance) || (totalWithinSlack(total, rows, tolerance) && meetsEveryRow(rows, point, tolerance)));
