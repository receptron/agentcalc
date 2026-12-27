/**
 * A start for an identity-link GLM without a constant column whose least-squares projection lies on the range's edge:
 * coefficients making every row's mean positive by a share of the largest row's terms, found as a point d with
 * Ad ≥ 1 and every row's terms Σ|Aᵢⱼdⱼ| at most (1 − reserve)/√ε (A the design, each column in units of its largest
 * entry), then scaled so the largest mean is the one asked for. The reserve leaves room for the search's rounding; a
 * caller retries a smaller one where the point found does not clear its margin. Pure.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { unitVector } from "./quadratic-step-math";
import type { Constraint } from "./active-set-math";
import { feasibleStart } from "./quadratic-feasibility-math";

// The √ε share of the largest row's terms each mean of GLM's start must clear.
const MARGIN_SHARE = Math.sqrt(Number.EPSILON);

const largestOf = (values: readonly number[]): number => values.reduce((largest, value) => Math.max(largest, value), -Infinity);

/** Each column's largest absolute entry, or 1 for a column of zeros. */
const columnLargest = (design: readonly (readonly number[])[]): number[] => design.map((column) => largestOf(column.map(Math.abs)) || 1);

/** Row `row` of the design in its columns' units. */
const unitRow = (design: readonly (readonly number[])[], largest: readonly number[], row: number): number[] =>
  design.map((column, j) => (column[row] ?? 0) / (largest[j] ?? 1));

/** Over (d, u), u bounding |d|: each row's mean at least 1, and its terms Σ|Aᵢⱼ|uⱼ at most `limit`. */
function marginRows(rows: readonly number[][], n: number, limit: number): Constraint[] {
  const over = (d: readonly number[], u: readonly number[]): number[] => [...d, ...u];
  const zero = Array.from({ length: n }, () => 0);
  const atLeastOne = rows.map((row) => ({
    normal: over(
      row.map((entry) => -entry),
      zero,
    ),
    rhs: -1,
    equality: false,
  }));
  const bounding = zero.flatMap((_, j) => [1, -1].map((sign) => ({ normal: over(unitVector(n, j, sign), unitVector(n, j, -1)), rhs: 0, equality: false })));
  const limited = rows.map((row) => ({ normal: over(zero, row.map(Math.abs)), rhs: limit, equality: false }));
  return [...atLeastOne, ...bounding, ...limited];
}

/** The means x·β over the design's rows. */
const meansAt = (design: readonly (readonly number[])[], beta: readonly number[]): number[] =>
  Array.from({ length: design[0]?.length ?? 0 }, (_, row) => design.reduce((total, column, j) => total + (column[row] ?? 0) * (beta[j] ?? 0), 0));

/** Coefficients whose means x·β are all positive with the largest `largestMean`, in the design's own units; null
 *  where there are none or they do not map back to finite coefficients with every mean positive. */
export function positiveStart(design: readonly (readonly number[])[], largestMean: number, reserve: number): number[] | null {
  const largest = columnLargest(design);
  const n = largest.length;
  const rows = Array.from({ length: design[0]?.length ?? 0 }, (_, row) => unitRow(design, largest, row));
  const limit = (1 - reserve) / MARGIN_SHARE;
  const found = feasibleStart(
    marginRows(rows, n, limit),
    [],
    Array.from({ length: 2 * n }, () => ({ lower: -Infinity, upper: Infinity })),
  );
  if (isSpreadsheetErrorValue(found)) return null;
  const d = found.x.slice(0, n);
  const shrink = largestMean / largestOf(rows.map((row) => row.reduce((total, entry, j) => total + entry * (d[j] ?? 0), 0)));
  const beta = d.map((value, j) => (value * shrink) / (largest[j] ?? 1));
  return shrink > 0 && beta.every(Number.isFinite) && meansAt(design, beta).every((mean) => mean > 0) ? beta : null;
}
