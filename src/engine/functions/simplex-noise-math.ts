/**
 * The simplex's rounding, tracked as an error bound on each tableau cell: how far the cell may be from its exact value,
 * first order in the unit roundoff, plus the absolute error an underflow can leave. A cell as given is exact (bound 0)
 * unless the caller says otherwise. Dividing the pivot row, and subtracting a multiple of it from another row, add their
 * own rounding and carry the errors of the cells, of the pivot and of the factor used. The bounds say whether an answer meets
 * its rows and whether a value is surely not 0; only the second solve lets them admit a gain. Pure.
 */

// The unit roundoff of a double.
const ROUNDING = Number.EPSILON;
// The absolute error an inexact operation may leave when its result underflows.
const UNDERFLOW = Number.MIN_VALUE;
// The smallest normal double: below it a value has lost digits and is not judged by its error bound.
const SMALLEST_NORMAL = 2 ** -1022;
// A value counts as nonzero once it is this many times its error bound: the bound is first order, so it needs room.
export const SURE = 16;

/** One row of a tableau: its cells and each cell's error bound. */
export interface NoisyRow {
  cells: number[];
  noise: number[];
}

/** A bound computed from carried errors, kept at least the smallest double where any error was carried, so underflow does
 *  not turn an error into none. */
const floored = (noise: number, carried: number): number => (carried > 0 ? Math.max(noise, UNDERFLOW) : noise);

/** The error a rounded operation with result `value` adds; none when the operation was exact. */
const roundingOf = (value: number, exact: boolean): number => (exact ? 0 : ROUNDING * Math.abs(value) + UNDERFLOW);

/** The pivot row divided by its entry in `column`: each cell's error, the pivot's error carried through, and the division's rounding. */
export function dividedRow(row: NoisyRow, column: number): NoisyRow {
  const pivot = row.cells[column] ?? 1;
  const pivotNoise = row.noise[column] ?? 0;
  const cells = row.cells.map((value) => value / pivot);
  const noise = cells.map((value, at) => {
    const carried = (row.noise[at] ?? 0) + Math.abs(row.cells[at] ?? 0) * pivotNoise;
    const divided = ((row.noise[at] ?? 0) + Math.abs(value) * pivotNoise) / Math.abs(pivot);
    return floored(divided, carried) + roundingOf(value, (row.cells[at] ?? 0) === 0);
  });
  return { cells, noise };
}

/** A row less its entry in `column` times the divided pivot row. A factor of exactly 0 subtracts nothing, but one that is
 *  not exact may stand for a nonzero factor, so its error times the pivot row is carried. */
export function eliminatedRow(row: NoisyRow, column: number, divided: NoisyRow): NoisyRow {
  const factor = row.cells[column] ?? 0;
  const factorNoise = row.noise[column] ?? 0;
  if (factor === 0 && factorNoise === 0) return row;
  const carried = (at: number): number => {
    const scaled = factorNoise * Math.abs(divided.cells[at] ?? 0);
    return (row.noise[at] ?? 0) + floored(scaled, factorNoise * ((divided.cells[at] ?? 0) === 0 ? 0 : 1));
  };
  if (factor === 0) return { cells: row.cells, noise: row.cells.map((_, at) => carried(at)) };
  const cells = row.cells.map((value, at) => value - factor * (divided.cells[at] ?? 0));
  const noise = row.cells.map((value, at) => {
    const exact = (divided.cells[at] ?? 0) === 0;
    const product = roundingOf(factor * (divided.cells[at] ?? 0), exact);
    const pivotRow = floored(Math.abs(factor) * (divided.noise[at] ?? 0), divided.noise[at] ?? 0);
    return carried(at) + pivotRow + roundingOf(value, exact) + product;
  });
  return { cells, noise };
}

/** Whether a value is surely above 0: a normal double, and past SURE times its error bound. */
export const isBeyondNoise = (value: number, noise: number): boolean => value >= SMALLEST_NORMAL && value > SURE * noise;

/** The error bound of a sum of `terms` whose parts carry `noises`: their errors plus the rounding of the sum itself. */
export function sumNoise(terms: readonly number[], noises: readonly number[]): number {
  const share = ROUNDING * (terms.length + 1);
  const rounding = terms.reduce((total, term) => total + (term === 0 ? 0 : share * Math.abs(term) + UNDERFLOW), 0);
  return noises.reduce((total, noise) => total + noise, rounding);
}
