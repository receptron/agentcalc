/**
 * How far a Jacobi pair's dot product γ can be from exact. A row that is 0 in both columns adds an exact 0 and stays 0
 * under every rotation of the pair, so it carries no rounding. Pure.
 */

// An entry or product below the normal range rounds by up to half of this, whatever its size.
const SMALLEST_SUBNORMAL = 2 ** -1074;

/** The rows where `first` or `second` is not 0. */
export const pairSupport = (first: readonly number[], second: readonly number[]): number =>
  first.reduce((count, value, row) => (value !== 0 || (second[row] ?? 0) !== 0 ? count + 1 : count), 0);

/** γ's rounding over `support` rows: ε of the two lengths per row, and, below the normal range, each row's two entries
 *  rounded apart (times the `largest` entry) and the product rounded itself. */
export const dotRounding = (support: number, firstLength: number, secondLength: number, largest: number): number =>
  support * (Number.EPSILON * firstLength * secondLength + SMALLEST_SUBNORMAL * (largest + 1));
