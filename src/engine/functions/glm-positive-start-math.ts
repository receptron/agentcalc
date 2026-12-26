/**
 * A start for an identity-link GLM without a constant column whose least-squares projection lies on the range's edge:
 * coefficients making every row's mean positive, found as a point with Ad ≥ 1 (A the design, each column in units of
 * its largest entry), then scaled so the largest mean is a half. Such a point exists exactly where some coefficients
 * make every mean positive. Pure.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { Constraint } from "./active-set-math";
import { feasibleStart } from "./quadratic-feasibility-math";

// The largest starting mean: inside a binomial range, and as far from 0 as the rows' spread allows.
const LARGEST_START_MEAN = 0.5;

/** Each column's largest absolute entry, or 1 for a column of zeros. */
const columnLargest = (design: readonly (readonly number[])[]): number[] =>
  design.map((column) => column.reduce((most, entry) => Math.max(most, Math.abs(entry)), 0) || 1);

/** Row `row` of the design in its columns' units. */
const unitRow = (design: readonly (readonly number[])[], largest: readonly number[], row: number): number[] =>
  design.map((column, j) => (column[row] ?? 0) / (largest[j] ?? 1));

/** Coefficients whose means x·β are all positive with the largest a half, in the design's own units; null without. */
export function positiveStart(design: readonly (readonly number[])[]): number[] | null {
  const largest = columnLargest(design);
  const rowCount = design[0]?.length ?? 0;
  const rows = Array.from({ length: rowCount }, (_, row) => unitRow(design, largest, row));
  const atLeastOne: Constraint[] = rows.map((row) => ({ normal: row.map((entry) => -entry), rhs: -1, equality: false }));
  const found = feasibleStart(
    atLeastOne,
    [],
    largest.map(() => ({ lower: -Infinity, upper: Infinity })),
  );
  if (isSpreadsheetErrorValue(found)) return null;
  const means = rows.map((row) => row.reduce((total, entry, j) => total + entry * (found.x[j] ?? 0), 0));
  const shrink = LARGEST_START_MEAN / Math.max(...means);
  return Number.isFinite(shrink) && shrink > 0 ? found.x.map((value, j) => (value * shrink) / (largest[j] ?? 1)) : null;
}
