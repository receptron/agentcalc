/**
 * Whether a robust Wald test's block is singular, decided from the score rows in the design's coordinates rather than
 * from the score numerators adj(G)·S: each observation's weighted design row with a nonzero factor,
 * or each cluster's exact sum of weighted design rows times residual numerators. With those rows S, each weighted by a positive
 * number, and G the design's whole-number Gram matrix, the block of the tested coordinates is singular exactly when
 * some z ≠ 0 has S·z = 0 and (G·z)ᵤ = 0 for every untested coordinate u: when those rows stacked have rank below G's
 * size. Within its own work budget only. Pure.
 */

import { bitLength } from "./dyadic-sum-math";
import { EXACT_WORK_BUDGET, wordsOf, type ExactDesign } from "./exact-scores-math";

/** Rows spanning the same directions as the score rows, in the design's coordinates, and the design's G. */
export interface ScoreSpan {
  rows: readonly (readonly bigint[])[];
  gram: readonly (readonly bigint[])[];
}

// The elimination's cost in products of its entries' words, per entry and step.
const ELIMINATION_PRODUCTS = 2;

const absolute = (value: bigint): bigint => (value < 0n ? -value : value);

/** Each weighted design row whose factor is not exactly 0, formed when asked: an observation's score is that row times
 *  its factor and a positive weight, and HAC's runs recover the rows from their sums, so both span what these rows span. */
export const observationSpan =
  ({ weighted, gram }: ExactDesign, factors: readonly bigint[]): (() => ScoreSpan) =>
  () => ({ rows: factors.flatMap((factor, i) => (factor === 0n ? [] : [weighted.map((column) => column[i] ?? 0n)])), gram });

/** The work of eliminating `count` rows over `width` columns, entries of `widestBits`, in products of words: step s
 *  works on minors of s rows. */
export function eliminationCost(count: number, width: number, widestBits: number): number {
  const entryBits = widestBits + bitLength(BigInt(width));
  const steps = Array.from({ length: width }, (_, step) => wordsOf((step + 1) * entryBits) ** 2).reduce((sum, cost) => sum + cost, 0);
  return ELIMINATION_PRODUCTS * count * width * steps;
}

/** Whether that elimination is within the work budget. */
export const isEliminationAffordable = (count: number, width: number, widestBits: number): boolean =>
  eliminationCost(count, width, widestBits) <= EXACT_WORK_BUDGET;

/** Whether the elimination of `rows` over `width` columns is within the work budget. */
export function isRankAffordable(rows: readonly (readonly bigint[])[], width: number): boolean {
  const widestBits = rows.reduce((bits, row) => row.reduce((widest, value) => Math.max(widest, bitLength(absolute(value))), bits), 1);
  return isEliminationAffordable(rows.length, width, widestBits);
}

/** One fraction-free step: every row below the pivot's combined with it, divided exactly by the previous pivot. */
export function eliminateBelow(rows: bigint[][], at: number, column: number, previous: bigint): void {
  const pivotRow = rows[at] ?? [];
  const pivot = pivotRow[column] ?? 0n;
  rows.slice(at + 1).forEach((row) => {
    const lead = row[column] ?? 0n;
    row.forEach((value, j) => {
      row[j] = (pivot * value - lead * (pivotRow[j] ?? 0n)) / previous;
    });
  });
}

/** The rank of whole-number rows, by fraction-free elimination: each entry stays a minor, so every division is exact. */
export function exactRank(source: readonly (readonly bigint[])[], width: number): number {
  const rows = source.map((row) => [...row]);
  const state = { rank: 0, previous: 1n };
  Array.from({ length: width }, (_, column) => column).forEach((column) => {
    const found = rows.findIndex((row, at) => at >= state.rank && (row[column] ?? 0n) !== 0n);
    if (found === -1) return;
    [rows[state.rank], rows[found]] = [rows[found] ?? [], rows[state.rank] ?? []];
    eliminateBelow(rows, state.rank, column, state.previous);
    state.previous = rows[state.rank]?.[column] ?? 1n;
    state.rank += 1;
  });
  return state.rank;
}

/** Whether the block of the coordinates from `first` up to `size` is singular; null past the work budget. */
export function isTestedBlockSingular({ rows, gram }: ScoreSpan, first: number, size: number): boolean | null {
  const untested = gram.filter((_, u) => u < first || u >= size);
  const stacked = [...rows.filter((row) => row.some((value) => value !== 0n)), ...untested];
  if (!isRankAffordable(stacked, gram.length)) return null;
  return exactRank(stacked, gram.length) < gram.length;
}
