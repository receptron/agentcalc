/**
 * The simplex's rounding, tracked as an error bound on each tableau cell: how far the cell may be from its exact value,
 * first order in the unit roundoff. A row as given is exact (bound 0). Dividing the pivot row, and subtracting a
 * multiple of it from another row, add their own rounding and carry the errors of the cells, of the pivot and of the
 * factor used. A value then counts as nonzero once it passes the simplex's fixed tolerance, as before, or once it is
 * several times its own error bound, so a row of tiny but exact coefficients is not read as zero. Pure.
 */

// The unit roundoff of a double.
const ROUNDING = Number.EPSILON;
// A value counts as nonzero once it is this many times its error bound: the bound is first order, so it needs room.
export const SURE = 16;

/** One row of a tableau: its cells and each cell's error bound. */
export interface NoisyRow {
  cells: number[];
  noise: number[];
}

/** The pivot row divided by its entry in `column`: each cell's error, the pivot's error carried through, and the division's rounding. */
export function dividedRow(row: NoisyRow, column: number): NoisyRow {
  const pivot = row.cells[column] ?? 1;
  const pivotNoise = row.noise[column] ?? 0;
  const cells = row.cells.map((value) => value / pivot);
  const noise = cells.map((value, at) => ((row.noise[at] ?? 0) + Math.abs(value) * pivotNoise) / Math.abs(pivot) + ROUNDING * Math.abs(value));
  return { cells, noise };
}

/** A row less its entry in `column` times the divided pivot row. A factor of exactly 0 subtracts nothing, but one that is
 *  not exact may stand for a nonzero factor, so its error times the pivot row is carried. */
export function eliminatedRow(row: NoisyRow, column: number, divided: NoisyRow): NoisyRow {
  const factor = row.cells[column] ?? 0;
  const factorNoise = row.noise[column] ?? 0;
  const carried = (at: number): number => (row.noise[at] ?? 0) + factorNoise * Math.abs(divided.cells[at] ?? 0);
  if (factor === 0) return { cells: row.cells, noise: row.cells.map((_, at) => carried(at)) };
  const cells = row.cells.map((value, at) => value - factor * (divided.cells[at] ?? 0));
  const noise = row.cells.map((value, at) => {
    const product = Math.abs(factor * (divided.cells[at] ?? 0));
    return carried(at) + Math.abs(factor) * (divided.noise[at] ?? 0) + 2 * ROUNDING * (Math.abs(value) + product);
  });
  return { cells, noise };
}

/** Whether a value is known to be above 0: past the simplex's fixed `tolerance`, or past SURE times its error bound. */
export const isSurelyPositive = (value: number, noise: number, tolerance: number): boolean => value > tolerance || value > SURE * noise;

/** The error bound of a sum of `terms` whose parts carry `noises`: their errors plus the rounding of the sum itself. */
export const sumNoise = (terms: readonly number[], noises: readonly number[]): number =>
  noises.reduce((total, noise) => total + noise, 0) + ROUNDING * (terms.length + 1) * terms.reduce((total, term) => total + Math.abs(term), 0);

/** The error bound of `numerator` / `denominator` when each carries its own: both carried through, and the division's rounding. */
export function quotientNoise(numerator: { value: number; noise: number }, denominator: { value: number; noise: number }): number {
  const quotient = Math.abs(numerator.value / denominator.value);
  return (numerator.noise + quotient * denominator.noise) / Math.abs(denominator.value) + ROUNDING * quotient;
}

/** Whether two values are equal within SURE times the sum of their error bounds, and never apart by more than `tolerance`:
 *  calling values apart by more than their errors a tie would pick the larger. */
export const isTie = (first: { value: number; noise: number }, second: { value: number; noise: number }, tolerance: number): boolean =>
  Math.abs(first.value - second.value) <= Math.min(tolerance, SURE * (first.noise + second.noise));
