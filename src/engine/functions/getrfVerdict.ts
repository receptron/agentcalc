/**
 * Whether LAPACK's getrf, the LU elimination numpy.linalg's inv, solve and det run, reaches an exact 0 pivot:
 * where numpy refuses a matrix as singular. Each pivot is the entry of largest magnitude, the first of those
 * that tie (BLAS idamax), and each multiplier is taken times 1/pivot (getf2), so an exactly dependent column
 * cancels to an exact 0 where a scaled elimination can leave a rounding residual. Worked on the matrix as
 * written, in its own arithmetic: shifted by powers of two, 1/pivot and sfmin round differently. Pure.
 */

// LAPACK's sfmin: from here up 1/pivot cannot overflow, and getf2 multiplies by it rather than dividing.
const SMALLEST_NORMAL = 2 ** -1022;

/** getrf's pivot in `column`: the largest magnitude, the first of those that tie; -1 when every entry is 0 or NaN. */
export const getrfPivotIndex = (column: readonly number[]): number =>
  column.reduce<{ index: number; size: number }>((largest, value, index) => (Math.abs(value) > largest.size ? { index, size: Math.abs(value) } : largest), {
    index: -1,
    size: 0,
  }).index;

/** `entry`'s multiplier of the pivot row as getf2 forms it: times 1/pivot, or divided by a pivot below sfmin. */
export const getrfMultiplier = (entry: number, pivot: number): number => (Math.abs(pivot) >= SMALLEST_NORMAL ? entry * (1 / pivot) : entry / pivot);

type Step = "going" | "zero pivot" | "no verdict";

/** Each row below `k` takes its multiple of row `k`. */
function eliminateBelow(lu: number[][], k: number): void {
  const pivotRowValues = lu[k] ?? [];
  const pivotValue = pivotRowValues[k] ?? 0;
  lu.slice(k + 1).forEach((row) => {
    const factor = getrfMultiplier(row[k] ?? 0, pivotValue);
    row.forEach((value, col) => {
      if (col > k) row[col] = value - factor * (pivotRowValues[col] ?? 0);
    });
  });
}

/** Column `k`'s step: its pivot row brought up and the rows below eliminated, unless it has no pivot. */
function step(lu: number[][], k: number): Step {
  const column = lu.slice(k).map((row) => row[k] ?? 0);
  // A pivot column past the largest number cannot be all 0, and what follows from it is no verdict.
  if (!column.every(Number.isFinite)) return "no verdict";
  const offset = getrfPivotIndex(column);
  if (offset === -1) return "zero pivot";
  const pivotRow = lu[k + offset];
  const current = lu[k];
  if (pivotRow !== undefined && current !== undefined) [lu[k], lu[k + offset]] = [pivotRow, current];
  eliminateBelow(lu, k);
  return "going";
}

/** Whether getrf on `matrix` reaches an exact 0 pivot; false once the column it pivots in holds a value that is not finite. */
export function getrfReachesZeroPivot(matrix: readonly (readonly number[])[]): boolean {
  const lu = matrix.map((row) => [...row]);
  const outcome = lu.reduce<Step>((state, _, k) => (state === "going" ? step(lu, k) : state), "going");
  return outcome === "zero pivot";
}
