/**
 * When GLM's IRLS has settled: no row's linear predictor moves by more than STEP_SHARE of that row's own size, the sum
 * of its terms' magnitudes Σ|x·β| (and of 1 where the predictor is dimensionless: a log, logit, probit or cloglog
 * link). Each term x·β does not depend on its column's units, so neither does the test; an identity or inverse
 * predictor of any magnitude is read against its own size, and one row's size does not loosen another's. Pure.
 */

// IRLS's settling share, as LOGIT's step test.
export const STEP_SHARE = 1e-11;

/** A row's predictor size: the sum of its terms' magnitudes, Σ|x·β|. */
export const termSize = (entries: readonly number[], coefficients: readonly number[]): number =>
  entries.reduce((total, entry, j) => total + Math.abs(entry * (coefficients[j] ?? 0)), 0);

/** Whether every row's predictor move is within its settling room; a move or size that is not finite has not settled. */
export function predictorSettled(moves: readonly number[], sizes: readonly number[], carriesUnits: boolean): boolean {
  return moves.every((move, row) => {
    const size = Math.max(sizes[row] ?? Number.NaN, carriesUnits ? 0 : 1);
    return Number.isFinite(move) && Number.isFinite(size) && Math.abs(move) <= STEP_SHARE * size;
  });
}

/** The first column whose entries are one finite, nonzero value: the constant, in whatever units it is given. */
export const constantEntry = (columns: readonly (readonly number[])[]): { column: number; entry: number } | null =>
  columns.reduce<{ column: number; entry: number } | null>((found, entries, column) => {
    const entry = entries[0] ?? 0;
    const isConstant = entry !== 0 && Number.isFinite(entry) && entries.every((value) => value === entry);
    return found ?? (isConstant ? { column, entry } : null);
  }, null);
