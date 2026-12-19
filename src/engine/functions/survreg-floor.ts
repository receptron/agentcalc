// How rounding in the rows a least-squares line is fitted on carries through the line to any row.

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { inverse, type Matrix } from "./matrix-math";

/** Row i of the design: the columns' values there and a constant 1. */
export const designRow = (columns: readonly (readonly number[])[], i: number): number[] => [...columns.map((column) => column[i] ?? 0), 1];

/** (X̃ᵀX̃)⁻¹ over the kept rows of the columns and a constant; #NUM! where they are collinear, or where rounding
 *  lets a singular Gram matrix invert to a diagonal that is not positive (a positive definite inverse has none). */
export function gramInverseOf(columns: readonly (readonly number[])[], kept: readonly boolean[]): Matrix | SpreadsheetError {
  const rows = kept.map((_, i) => i).filter((i) => kept[i]);
  const design = [...columns, kept.map(() => 1)].map((column) => rows.map((i) => column[i] ?? 0));
  const found = inverse(design.map((left) => design.map((right) => left.reduce((sum, value, r) => sum + value * (right[r] ?? 0), 0))));
  if (isSpreadsheetErrorValue(found)) return found;
  return found.every((row, j) => (row[j] ?? 0) > 0 && Number.isFinite(row[j])) ? found : NUM_ERROR;
}

const dot = (left: readonly number[], right: readonly number[]): number => left.reduce((sum, value, h) => sum + value * (right[h] ?? 0), 0);

/** The rounding the line carries to row i, Σ_k |h_ik|·unit_k over the basis rows k, where h_ik = x̃_i·(X̃ᵀX̃)⁻¹·x̃_k is
 *  how far the line's value at i moves when row k's y moves by 1; and a bound at or above it that costs no pairs. */
export interface Propagation {
  exact: (i: number) => number;
  bound: (i: number) => number;
}

// Covers the rounding of the exact sum's dot products, which can lift it a few units past the bound's.
const BOUND_MARGIN = 2;

/** The rounding each row receives through the line. The bound is the triangle inequality on the same lever,
 *  |l·x_k| ≤ Σ_j |l_j|·|x_kj|, summed over k first, so it needs no pairs and holds whatever the inverse is. */
export function propagatedRounding(
  columns: readonly (readonly number[])[],
  units: readonly number[],
  basis: readonly boolean[],
  gramInverse: Matrix,
): Propagation {
  const rows = basis.map((_, k) => k).filter((k) => basis[k]);
  const basisRows = rows.map((k) => designRow(columns, k));
  const leverOf = (i: number): number[] => gramInverse.map((row) => dot(row, designRow(columns, i)));
  const reach = gramInverse.map((_, j) => basisRows.reduce((sum, row, r) => sum + Math.abs(row[j] ?? 0) * (units[rows[r] ?? 0] ?? 0), 0));
  return {
    exact: (i) => {
      const lever = leverOf(i);
      return basisRows.reduce((sum, row, r) => sum + Math.abs(dot(lever, row)) * (units[rows[r] ?? 0] ?? 0), 0);
    },
    bound: (i) => BOUND_MARGIN * leverOf(i).reduce((sum, value, j) => sum + Math.abs(value) * (reach[j] ?? 0), 0),
  };
}
