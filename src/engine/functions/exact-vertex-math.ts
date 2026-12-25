/**
 * Whether a row passes exactly through the one point other rows define, read from the doubles as stored: each row
 * scaled by a power of two to whole numbers, and ranks found by fraction-free (Bareiss) elimination, so exactly. Pure.
 */

import { dyadicOf } from "./dyadic-sum-math";
import { wholeNumbers } from "./exact-multiplier-sign-math";

/** A row normal·x ≤ rhs (or = rhs). */
export interface VertexRow {
  normal: readonly number[];
  rhs: number;
}

/** One elimination's progress: the rows, the rank so far and the last pivot, which divides the next step exactly. */
interface Elimination {
  rows: bigint[][];
  rank: number;
  previous: bigint;
}

/** The rank of a matrix of whole numbers. */
export function exactRank(m: readonly (readonly bigint[])[]): number {
  const width = m[0]?.length ?? 0;
  const start: Elimination = { rows: m.map((row) => [...row]), rank: 0, previous: 1n };
  return Array.from({ length: width }, (_, column) => column).reduce(eliminatedAt, start).rank;
}

/** The elimination after column `column`: a nonzero entry at or below the rank taken as pivot, and every row below it
 *  cleared in that column, each entry divided exactly by the previous pivot. */
function eliminatedAt(state: Elimination, column: number): Elimination {
  const { rows, rank, previous } = state;
  const pivotAt = rows.findIndex((row, at) => at >= rank && (row[column] ?? 0n) !== 0n);
  if (pivotAt < 0) return state;
  [rows[rank], rows[pivotAt]] = [rows[pivotAt] ?? [], rows[rank] ?? []];
  const pivotRow = rows[rank] ?? [];
  const pivot = pivotRow[column] ?? 1n;
  rows.slice(rank + 1).forEach((row) => {
    const lead = row[column] ?? 0n;
    row.forEach((value, j) => {
      if (j > column) row[j] = (pivot * value - lead * (pivotRow[j] ?? 0n)) / previous;
    });
    row[column] = 0n;
  });
  return { rows, rank: rank + 1, previous: pivot };
}

const wholeRow = (values: readonly number[]): bigint[] => wholeNumbers(values.map(dyadicOf));

/** Whether `held` defines one point over `variables` variables and `blocker` passes exactly through it: the held
 *  normals have full rank, and neither their right-hand sides nor the blocker raise it. False for a non-finite entry. */
export function meetsHeldVertex(held: readonly VertexRow[], blocker: VertexRow, variables: number): boolean {
  const augmented = [...held, blocker].map((row) => [...row.normal, -row.rhs]);
  if (!augmented.flat().every(Number.isFinite)) return false;
  if (exactRank(held.map((row) => wholeRow(row.normal))) !== variables) return false;
  return exactRank(augmented.map(wholeRow)) === variables;
}
