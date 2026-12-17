/**
 * numpy's means and standard deviations down axis 0 of a table held in rows (C order), as scikit-learn takes them to
 * centre and scale a block: a table of one column is one contiguous run, which numpy adds pairwise; each column of a
 * wider table is added row by row, from the top.
 */

import { numpySum, stdSummedBy, type Summing } from "./numpy-sum";
import { overflowSafe } from "./overflowSafe";
import { meanSummedBy } from "./sampleMean";

const topDown: Summing = (values) => values.reduce((sum, value) => sum + value, 0);

/** How numpy adds one column of a table `width` columns wide. */
const columnSum = (width: number): Summing => (width === 1 ? numpySum : topDown);

/** Each column's mean; one past the largest double is taken scaled down, and a column of one repeated value is that value. */
export function numpyColumnMeans(columns: readonly (readonly number[])[]): number[] {
  const mean = overflowSafe(meanSummedBy(columnSum(columns.length)), 1);
  return columns.map((column) => mean([...column]));
}

/** Each column's standard deviation with `ddof`; numpy divides by n − ddof or 0, whichever is larger, so an empty
 *  column is NaN and one no longer than ddof is infinite. */
export function numpyColumnStds(columns: readonly (readonly number[])[], ddof: number): number[] {
  const std = stdSummedBy(columnSum(columns.length));
  return columns.map((column) => std(column, Math.min(ddof, column.length)));
}
