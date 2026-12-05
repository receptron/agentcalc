/**
 * Whether an x column adds something to a least-squares fit, given what the columns before it left of it.
 */

/** A column whose part left after the earlier columns is this small, relative to its size about its
 *  mean, is collinear with them. */
export const COLLINEAR_TOLERANCE = 1e-10;

/** Rounding of a column's own values can leave this many times rows · ε of its size even when it is
 *  exactly collinear, so a part below that is noise, whatever its size about its mean. */
export const ROUNDING_ALLOWANCE = 4;

/** The sizes the decision weighs: what is left of the column after the columns before it, its size
 *  about its mean (its own size in a fit without a constant), and its own size. */
export interface ColumnSizes {
  left: number;
  spread: number;
  whole: number;
}

/** A column far from 0 is judged by its spread, not by its size, so 1E12 + 1 … 5 is not collinear
 *  with the constant; a part left that rounding of the values could explain is collinear all the same.
 *  Once as many columns are kept as there are rows, every further column is collinear with them,
 *  whatever rounding leaves of it. */
export function addsToFit({ left, spread, whole }: ColumnSizes, rows: number, keptBefore: number): boolean {
  if (keptBefore >= rows) return false;
  const roundingFloor = ROUNDING_ALLOWANCE * rows * Number.EPSILON * whole;
  return left > COLLINEAR_TOLERANCE * spread && left > roundingFloor;
}
