/**
 * When GLM's IRLS has settled: no row's linear predictor moves by more than STEP_SHARE of that row's own size, the sum
 * of its terms' magnitudes Σ|x·β| (and of 1 where the predictor is dimensionless: a log, logit, probit or cloglog
 * link), beyond the rounding the move itself carries. Each term x·β does not depend on its column's units, so neither
 * does the test; an identity or inverse predictor of any magnitude is read against its own size, one row's size does
 * not loosen another's, and a row whose terms vanish still settles within its rounding. Pure.
 */

// IRLS's settling share, as LOGIT's step test.
export const STEP_SHARE = 1e-11;
// Each row's working residual and predictor, in ulps, as the rounding a step's solve carries from them.
const RESIDUAL_ROUNDINGS = 4;

/** A row's predictor size: the sum of its terms' magnitudes, Σ|x·β|. */
export const termSize = (entries: readonly number[], coefficients: readonly number[]): number =>
  entries.reduce((total, entry, j) => total + Math.abs(entry * (coefficients[j] ?? 0)), 0);

/** A row's size for settling: its terms' magnitudes, and at least 1 where the predictor is dimensionless. */
export const settlingSize = (size: number, carriesUnits: boolean): number => Math.max(size, carriesUnits ? 0 : 1);

/** Whether every row's predictor move is within STEP_SHARE of its settling size or, past that, within the rounding
 *  `rounding(row)` says it carries; the first unsettled row ends the reading, and a value that is not finite has not
 *  settled. */
export function predictorSettled(moves: readonly number[], sizes: readonly number[], carriesUnits: boolean, rounding: (row: number) => number): boolean {
  return moves.every((move, row) => {
    const room = STEP_SHARE * settlingSize(sizes[row] ?? Number.NaN, carriesUnits);
    if (!Number.isFinite(move) || !Number.isFinite(room)) return false;
    if (Math.abs(move) <= room) return true;
    const allowance = rounding(row);
    return Number.isFinite(allowance) && Math.abs(move) <= room + allowance;
  });
}

/**
 * The rounding row `row`'s move carries from each row's working residual and predictor: the move is the weighted hat
 * matrix's row times their rounding δ (RESIDUAL_ROUNDINGS ulps of |r| and of the settling size), at most
 * Σₖ |x·H⁻¹·xₖ|·wₖ·δₖ. That is 0 across rows no column joins, and stays bounded as a group's weights vanish.
 */
export function hatRounding(
  columns: readonly (readonly number[])[],
  covariance: readonly (readonly number[])[],
  weights: readonly number[],
  deviations: readonly number[],
  row: number,
): number {
  const reach = covariance.map((line) => line.reduce((total, value, k) => total + value * (columns[k]?.[row] ?? 0), 0));
  return weights.reduce((total, weight, other) => {
    const hat = Math.abs(columns.reduce((sum, column, j) => sum + (column[other] ?? 0) * (reach[j] ?? 0), 0));
    return total + hat * (weight * RESIDUAL_ROUNDINGS * Number.EPSILON * (deviations[other] ?? Number.NaN));
  }, 0);
}

// The share of a row's size its predictor may carry in rounding and still resolve its mean: one past it moves that
// mean by more than a tenth of a percent, as for signed outcomes cancelling to within their own rounding.
export const RESOLVED_SHARE = 1e-3;

/** Whether a row's mean has fallen below its outcome's rounding toward a 0 its link reaches only at an infinite
 *  predictor: there y − μ no longer carries μ, so the row's move is IRLS escaping rather than rounding. */
export const escapesOutcome = (outcome: number, mean: number, reachesZeroMean: boolean): boolean =>
  !reachesZeroMean && Math.abs(mean) < RESIDUAL_ROUNDINGS * Number.EPSILON * Math.abs(outcome);

/** The first column whose entries are one finite, nonzero value: the constant, in whatever units it is given. */
export const constantEntry = (columns: readonly (readonly number[])[]): { column: number; entry: number } | null =>
  columns.reduce<{ column: number; entry: number } | null>((found, entries, column) => {
    const entry = entries[0] ?? 0;
    const isConstant = entry !== 0 && Number.isFinite(entry) && entries.every((value) => value === entry);
    return found ?? (isConstant ? { column, entry } : null);
  }, null);
