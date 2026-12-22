/**
 * How far a Jacobi pair's dot product γ can be from exact. A row that is 0 in both columns adds an exact 0 and stays 0
 * under every rotation of that pair, so it carries no rounding. These bound γ's rounding on the entries as they are,
 * not on the shifted products svd-math takes γ from. Pure.
 */

// Below this an entry or product holds fewer digits than a double, and rounds by an absolute amount instead.
const SMALLEST_NORMAL = 2 ** -1022;
// An entry or product below the normal range rounds by up to half of this, whatever its size.
const SMALLEST_SUBNORMAL = 2 ** -1074;

/** The rows where `first` or `second` is not 0. */
export const pairSupport = (first: readonly number[], second: readonly number[]): number =>
  first.reduce((count, value, row) => (value !== 0 || (second[row] ?? 0) !== 0 ? count + 1 : count), 0);

const isSubnormal = (value: number): boolean => value !== 0 && Math.abs(value) < SMALLEST_NORMAL;

/** Whether working out γ meets the subnormal range: an entry of either column, or a product of two, below it. */
export const touchesSubnormals = (first: readonly number[], second: readonly number[]): boolean =>
  first.some((value, row) => {
    const other = second[row] ?? 0;
    return isSubnormal(value) || isSubnormal(other) || (value !== 0 && other !== 0 && Math.abs(value * other) < SMALLEST_NORMAL);
  });

/** γ's absolute rounding where it meets the subnormal range, over `support` rows: each row's two entries rounded apart
 *  (times the `largest` entry) and their product rounded itself. */
export const subnormalRounding = (support: number, largest: number): number => support * SMALLEST_SUBNORMAL * (largest + 1);
