/**
 * Whether a row passes exactly through the one point other rows define, read from the doubles as stored: each row
 * scaled by a power of two to whole numbers, and ranks found by fraction-free (Bareiss) elimination, so exactly. Pure.
 */

import { dyadicOf } from "./dyadic-sum-math";
import { determinant, wholeNumbers } from "./exact-multiplier-sign-math";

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

// How far x may lie from the vertex, as a power of two of its largest coordinate: a few dozen ulps, the rounding the
// search leaves at a vertex, and well inside what a real step to a row would move it.
const VERTEX_SLACK_BITS = 46n;

/** Whether `held` defines one point over x's variables, `blocker` passes exactly through it, and x lies within
 *  VERTEX_SLACK_BITS of it: the held normals have full rank, neither their right-hand sides nor the blocker raise it,
 *  and x is that point up to its rounding. False for a non-finite entry. */
export function meetsHeldVertex(held: readonly VertexRow[], blocker: VertexRow, x: readonly number[]): boolean {
  const augmented = [...held, blocker].map((row) => [...row.normal, -row.rhs]);
  if (![...augmented.flat(), ...x].every(Number.isFinite)) return false;
  if (exactRank(held.map((row) => wholeRow(row.normal))) !== x.length) return false;
  if (exactRank(augmented.map(wholeRow)) !== x.length) return false;
  return isNearVertex(x, independentRows(held.map((row) => wholeRow([...row.normal, row.rhs]))));
}

/** The first rows, in order, that each raise the rank of those before them. */
const independentRows = (rows: readonly bigint[][]): bigint[][] =>
  rows.reduce<bigint[][]>((chosen, row) => (exactRank([...chosen, row]) > chosen.length ? [...chosen, row] : chosen), []);

/** Whether x lies within VERTEX_SLACK_BITS of the point square whole-number rows [normal | rhs] define, by Cramer's
 *  rule: vₖ = det(Nₖ) / det(N), Nₖ with column k replaced by the right-hand sides. */
function isNearVertex(x: readonly number[], rows: readonly bigint[][]): boolean {
  const normals = rows.map((row) => row.slice(0, x.length));
  const denominator = determinant(normals);
  const numerators = x.map((_, k) => determinant(rows.map((row) => row.map((value, j) => (j === k ? (row[x.length] ?? 0n) : value)).slice(0, x.length))));
  const largest = numerators.reduce((most, value) => (absolute(value) > most ? absolute(value) : most), 0n);
  const dyadics = x.map(dyadicOf);
  const shift = BigInt(Math.max(0, ...dyadics.map((entry) => -entry.power)));
  return dyadics.every((entry, k) => {
    const scaled = (entry.integer * denominator) << (BigInt(entry.power) + shift);
    return absolute(scaled - ((numerators[k] ?? 0n) << shift)) << VERTEX_SLACK_BITS <= largest << shift;
  });
}

const absolute = (value: bigint): bigint => (value < 0n ? -value : value);
