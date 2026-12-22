/**
 * How many rows a Jacobi pair's dot product can round over: a row that is 0 in both columns adds an exact 0 and stays
 * 0 under every rotation of the pair, so it carries no rounding. Pure.
 */

/** The rows where `first` or `second` is not 0. */
export const pairSupport = (first: readonly number[], second: readonly number[]): number =>
  first.reduce((count, value, row) => (value !== 0 || (second[row] ?? 0) !== 0 ? count + 1 : count), 0);
