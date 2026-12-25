/**
 * A bound on a robust covariance's rank, proved exactly where the exact scores are past their work budget. When y's
 * mean is exactly the least-squares fit (a kept column is constant and every kept column is exactly orthogonal to
 * y − ȳ), the residuals are y − ȳ, so every score is a multiple of a design row whose y is not ȳ, and the covariance's
 * rank is at most the count of those distinct rows. A tested block wider than that is singular. Pure.
 */

import { bitLength } from "./dyadic-sum-math";
import { columnBits, EXACT_WORK_BUDGET, sumOfProducts, wholeColumn, wordsOf, type ScoreSource } from "./exact-scores-math";

const isConstant = (column: readonly number[]): boolean => column[0] !== undefined && column[0] !== 0 && column.every((value) => value === column[0]);

/** n·yᵢ − Σy: y − ȳ read exactly, times n and y's power of two. */
function centred(ys: readonly number[]): bigint[] {
  const { integers } = wholeColumn(ys);
  const total = integers.reduce((sum, value) => sum + value, 0n);
  const count = BigInt(ys.length);
  return integers.map((value) => count * value - total);
}

/** Whether the orthogonality check is within the exact work budget, counted as `isExactWorkAffordable` counts: each of
 *  the n·k products costs its operands' words multiplied. */
function isCheckAffordable(columns: readonly (readonly number[])[], ys: readonly number[]): boolean {
  const centredWords = wordsOf(columnBits(ys) + bitLength(BigInt(ys.length)) + 1);
  const columnWords = columns.reduce((sum, column) => sum + wordsOf(columnBits(column)), 0);
  return ys.length * columnWords * centredWords <= EXACT_WORK_BUDGET;
}

/** The distinct design rows among those `active` marks, counted up to `cap`. */
function distinctRows(columns: readonly (readonly number[])[], active: readonly boolean[], cap: number): number {
  const rows = new Set<string>();
  active.some((isActive, i) => {
    if (isActive) rows.add(JSON.stringify(columns.map((column) => column[i])));
    return rows.size >= cap;
  });
  return rows.size;
}

/** The bound where y's mean is exactly the fit of `columns`, at most their count (no tested block is wider); null where
 *  that is not shown or the check is past budget. */
export function meanFitRankBound(columns: readonly (readonly number[])[], ys: readonly number[]): number | null {
  if (!columns.some(isConstant) || !isCheckAffordable(columns, ys)) return null;
  const residuals = centred(ys);
  const isMeanFit = columns.every((column) => sumOfProducts(wholeColumn(column).integers, residuals) === 0n);
  return isMeanFit
    ? distinctRows(
        columns,
        residuals.map((residual) => residual !== 0n),
        columns.length,
      )
    : null;
}

/** The bound for a fit whose exact scores are past budget: only an unweighted refit of the design's kept columns,
 *  whose y and columns are the fit's own, is read; null for any other source. */
export function sourceRankBound(design: readonly (readonly number[])[], kept: readonly boolean[], source: ScoreSource): number | null {
  if (source.kind !== "refit") return null;
  return meanFitRankBound(
    (source.design ?? design).filter((_, column) => kept[column]),
    source.ys,
  );
}
