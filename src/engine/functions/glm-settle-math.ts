/**
 * When GLM's IRLS has settled: no row's linear predictor moves by more than STEP_SHARE of that row's own size, the sum
 * of its terms' magnitudes Σ|x·β| (and of 1 where the predictor is dimensionless: a log, logit, probit or cloglog
 * link), beyond the rounding the move itself carries. Each term x·β does not depend on its column's units, so neither
 * does the test; an identity or inverse predictor of any magnitude is read against its own size, one row's size does
 * not loosen another's, and a row whose terms vanish still settles within its rounding. Pure.
 */

// IRLS's settling share, as LOGIT's step test.
export const STEP_SHARE = 1e-11;

/** A row's predictor size: the sum of its terms' magnitudes, Σ|x·β|. */
export const termSize = (entries: readonly number[], coefficients: readonly number[]): number =>
  entries.reduce((total, entry, j) => total + Math.abs(entry * (coefficients[j] ?? 0)), 0);

/** A row's size for settling: its terms' magnitudes, and at least 1 where the predictor is dimensionless. */
export const settlingSize = (size: number, carriesUnits: boolean): number => Math.max(size, carriesUnits ? 0 : 1);

/** Whether every row's predictor move is within its settling room and its rounding; a move, size or rounding that is
 *  not finite has not settled. */
export function predictorSettled(moves: readonly number[], sizes: readonly number[], roundings: readonly number[], carriesUnits: boolean): boolean {
  return moves.every((move, row) => {
    const [size, rounding] = [settlingSize(sizes[row] ?? Number.NaN, carriesUnits), roundings[row] ?? Number.NaN];
    return [move, size, rounding].every(Number.isFinite) && Math.abs(move) <= STEP_SHARE * size + rounding;
  });
}

// Each row's working residual and predictor, in ulps, as the rounding a step's solve carries from them.
const RESIDUAL_ROUNDINGS = 4;

/** The Euclidean length of `values`, scaled by the largest so no square overflows or underflows. */
export function scaledLength(values: readonly number[]): number {
  const largest = values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  if (largest === 0 || !Number.isFinite(largest)) return largest;
  return largest * Math.sqrt(values.reduce((total, value) => total + (value / largest) ** 2, 0));
}

/**
 * The rounding each row's move carries from the step's working residuals r and predictors: a move is x·H⁻¹·Xᵀ·W·δ for
 * the residuals' rounding δ (RESIDUAL_ROUNDINGS ulps of |r| and of each row's settling size), so by Cauchy–Schwarz in
 * W's inner product it is at most √(x·H⁻¹·x) · ‖δ‖_W, with no factor of H's condition.
 */
export function settleRounding(
  columns: readonly (readonly number[])[],
  covariance: readonly (readonly number[])[],
  weights: readonly number[],
  deviations: readonly number[],
): number[] {
  const residualLength = scaledLength(weights.map((weight, row) => Math.sqrt(weight) * RESIDUAL_ROUNDINGS * Number.EPSILON * (deviations[row] ?? Number.NaN)));
  return weights.map((_, row) => {
    const entries = columns.map((column) => column[row] ?? 0);
    const spread = covariance.reduce((total, line, j) => total + (entries[j] ?? 0) * line.reduce((sum, value, k) => sum + value * (entries[k] ?? 0), 0), 0);
    return Math.sqrt(Math.max(spread, 0)) * residualLength;
  });
}

/** The first column whose entries are one finite, nonzero value: the constant, in whatever units it is given. */
export const constantEntry = (columns: readonly (readonly number[])[]): { column: number; entry: number } | null =>
  columns.reduce<{ column: number; entry: number } | null>((found, entries, column) => {
    const entry = entries[0] ?? 0;
    const isConstant = entry !== 0 && Number.isFinite(entry) && entries.every((value) => value === entry);
    return found ?? (isConstant ? { column, entry } : null);
  }, null);
