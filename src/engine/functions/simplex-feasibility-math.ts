/**
 * Whether a point meets a linear row, judged in the row's own terms: by how far the row's sum passes its right side,
 * against the rounding of that row's own products and right side, never against a scale taken from other rows. Pure.
 */

import { sumOfProducts } from "./quadratic-step-math";
import type { LinearRow } from "./simplex-math";

const dot = (coefficients: readonly number[], x: readonly number[]): number => coefficients.reduce((total, value, at) => total + value * (x[at] ?? 0), 0);

/** How far x breaks the row: above a ≤ row's right side, below a ≥ row's, to either side of an = row's; 0 when met. */
export function rowExcess(row: LinearRow, x: readonly number[]): number {
  const over = dot(row.coefficients, x) - row.rhs;
  if (row.op === "<=") return Math.max(0, over);
  if (row.op === ">=") return Math.max(0, -over);
  return Math.abs(over);
}

/** The rounding the row's sum may carry at x: `tolerance` times the size of its products and its right side. */
export const rowRounding = (row: LinearRow, x: readonly number[], tolerance: number): number =>
  tolerance * (sumOfProducts(row.coefficients, x) + Math.abs(row.rhs));

/** Whether x meets the row within the rounding of the row's own terms; a NaN anywhere meets nothing. */
export const meetsRow = (row: LinearRow, x: readonly number[], tolerance: number): boolean => rowExcess(row, x) <= rowRounding(row, x, tolerance);

/** Whether x meets every row, each in its own terms. */
export const meetsEveryRow = (rows: readonly LinearRow[], x: readonly number[], tolerance: number): boolean => rows.every((row) => meetsRow(row, x, tolerance));
