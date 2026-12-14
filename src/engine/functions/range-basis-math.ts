/**
 * An orthonormal basis of a tall matrix's range at numpy's matrix_rank cut-off, from the Jacobi sweeps MSVD uses,
 * and the projection off it.
 */

import type { SpreadsheetError } from "../spreadsheet-errors";
import { dot } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";
import { tallRangeVectors } from "./svd-math";

/** The left singular vectors of an m×n `tall` matrix (m ≥ n) whose singular value exceeds σmax·m·ε; m×r. */
export const tallRangeBasis = (tall: Matrix): Matrix | SpreadsheetError => tallRangeVectors(tall, tall.length * Number.EPSILON);

/** What is left of `values` once projected off an orthonormal basis, twice so the first pass's rounding goes too. */
export function projectedOff(basis: Matrix, values: readonly number[]): number[] {
  const once = (vector: readonly number[]): number[] => {
    const weights = (basis[0] ?? []).map((_, column) =>
      dot(
        basis.map((row) => row[column] ?? 0),
        vector,
      ),
    );
    return vector.map((value, row) => value - dot(basis[row] ?? [], weights));
  };
  return once(once(values));
}
