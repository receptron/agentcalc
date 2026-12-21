/**
 * Whether a point meets a linear row, judged in the row's own terms: how far the row's sum passes its right side,
 * against `tolerance` times the larger of its right side and the size of its products, plus the error the point's own
 * values may carry. No other row's size enters. Every term is divided by the row's largest before it is summed, so
 * nothing overflows; a term that is not finite cannot be judged and fails. Pure.
 */

import { SURE } from "./simplex-noise-math";
import type { LinearRow } from "./simplex-math";

/** The row's terms at x: each coefficient times its value, each coefficient times its value's error bound, and the rhs. */
interface RowTerms {
  products: number[];
  errors: number[];
  rhs: number;
}

const termsAt = (row: LinearRow, x: readonly number[], noise: readonly number[]): RowTerms => ({
  products: row.coefficients.map((coefficient, at) => coefficient * (x[at] ?? 0)),
  errors: row.coefficients.map((coefficient, at) => Math.abs(coefficient) * (noise[at] ?? 0)),
  rhs: row.rhs,
});

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** How far the row's sum passes its rhs in the row's direction, 0 when met. */
function excessOf(op: LinearRow["op"], over: number): number {
  if (op === "<=") return Math.max(0, over);
  if (op === ">=") return Math.max(0, -over);
  return Math.abs(over);
}

/** The row's excess at x and what it may miss by, both in units of its largest term; null when a term is not finite. */
export function rowMiss(row: LinearRow, x: readonly number[], noise: readonly number[], tolerance: number): { excess: number; allowance: number } | null {
  const terms = termsAt(row, x, noise);
  const all = [...terms.products, ...terms.errors, terms.rhs];
  if (!all.every(Number.isFinite)) return null;
  const unit = all.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0);
  if (unit === 0) return { excess: 0, allowance: 0 };
  const products = terms.products.map((value) => value / unit);
  const size = Math.max(Math.abs(terms.rhs / unit), sum(products.map(Math.abs)));
  const allowance = tolerance * size + SURE * sum(terms.errors.map((value) => value / unit));
  return { excess: excessOf(row.op, sum(products) - terms.rhs / unit), allowance };
}

/** Whether x, whose values carry the error bounds `noise`, meets the row in its own terms. */
export function meetsRow(row: LinearRow, x: readonly number[], noise: readonly number[], tolerance: number): boolean {
  const miss = rowMiss(row, x, noise, tolerance);
  return miss !== null && miss.excess <= miss.allowance;
}

/** Whether x meets every row, each in its own terms. */
export const meetsEveryRow = (rows: readonly LinearRow[], x: readonly number[], noise: readonly number[], tolerance: number): boolean =>
  rows.every((row) => meetsRow(row, x, noise, tolerance));
