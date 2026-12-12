/**
 * statsmodels' map between any real numbers and the coefficients of a stationary autoregression (Monahan 1984,
 * through partial autocorrelations in (−1, 1) and the Durbin-Levinson recursion), so a fit searching freely
 * over the reals only ever meets stationary (and, negated, invertible) polynomials. These are
 * constrain_stationary_univariate and unconstrain_stationary_univariate of statsmodels.tsa.statespace.tools.
 */

/** The coefficients a row of partial autocorrelations builds by the Durbin-Levinson recursion, negated. */
function levinson(partials: readonly number[]): number[] {
  const last = partials.reduce<number[]>((row, partial, k) => [...row.slice(0, k).map((value, i) => value + partial * (row[k - i - 1] ?? 0)), partial], []);
  return last.map((value) => -value);
}

/** Free reals to the coefficients of a stationary polynomial, as constrain_stationary_univariate. */
export const constrainStationary = (free: readonly number[]): number[] => levinson(free.map((value) => value / Math.sqrt(1 + value * value)));

/** The partial autocorrelations one step of the recursion back, from the row of order k + 1. */
function stepBack(row: readonly number[]): number[] {
  const k = row.length - 1;
  const top = row[k] ?? 0;
  return row.slice(0, k).map((value, i) => (value - top * (row[k - i - 1] ?? 0)) / (1 - top * top));
}

/** Stationary coefficients back to free reals, as unconstrain_stationary_univariate; NaN outside the region. */
export function unconstrainStationary(coefficients: readonly number[]): number[] {
  if (coefficients.length === 0) return [];
  const rows = [coefficients.map((value) => -value)];
  coefficients.slice(1).forEach(() => rows.unshift(stepBack(rows[0] ?? [])));
  const partials = rows.map((row) => row[row.length - 1] ?? 0);
  return partials.map((partial) => partial / Math.sqrt(1 - partial * partial));
}
