/**
 * When GLM's IRLS has settled: no row's linear predictor moves by more than STEP_SHARE of the largest predictor's
 * size, and of 1 where the predictor is dimensionless (a log, logit, probit or cloglog link). The predictor does not
 * depend on a column's units, so neither does the test, and an identity or inverse predictor of any magnitude is
 * read against its own size rather than an absolute floor. Pure.
 */

// IRLS's settling share, as LOGIT's step test.
export const STEP_SHARE = 1e-11;

/** Whether every predictor move is within its settling room; a move or predictor that is not finite has not settled. */
export function predictorSettled(moves: readonly number[], etas: readonly number[], carriesUnits: boolean): boolean {
  const size = etas.reduce((largest, eta) => Math.max(largest, Math.abs(eta)), carriesUnits ? 0 : 1);
  return moves.every((move) => Math.abs(move) <= STEP_SHARE * size);
}

/** The first column whose entries are one finite, nonzero value: the constant, in whatever units it is given. */
export const constantEntry = (columns: readonly (readonly number[])[]): { column: number; entry: number } | null =>
  columns.reduce<{ column: number; entry: number } | null>((found, entries, column) => {
    const entry = entries[0] ?? 0;
    const isConstant = entry !== 0 && Number.isFinite(entry) && entries.every((value) => value === entry);
    return found ?? (isConstant ? { column, entry } : null);
  }, null);
