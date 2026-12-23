/**
 * The precision MinCovDet weighs distances by, and the supports the engine refuses as singular. Pure.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { symmetricEigen } from "./eigen-math";
import type { Matrix } from "./matrix-math";
import { biasedCovariance, meanOf } from "./mcd-covariance-math";

// A column whose spread is within this many units of its largest magnitude's last place is constant to rounding.
const CONSTANT_SPREAD_UNITS = 4;

/** scipy's `pinvh` as scikit-learn calls it: the inverse over the eigenvalues above N·ε times the largest in magnitude, the rest dropped. */
export function pseudoInverse(matrix: Matrix): Matrix | SpreadsheetError {
  const eigen = symmetricEigen(matrix);
  if (isSpreadsheetErrorValue(eigen)) return eigen;
  const largest = eigen.values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  const cutoff = matrix.length * Number.EPSILON * largest;
  const inverses = eigen.values.map((value) => (Math.abs(value) > cutoff ? 1 / value : 0));
  return matrix.map((_, i) =>
    matrix.map((_unused, j) => inverses.reduce((sum, inverse, k) => sum + (eigen.vectors[i]?.[k] ?? 0) * inverse * (eigen.vectors[j]?.[k] ?? 0), 0)),
  );
}

/** The rows' covariance formed from their differences from the first row, centred: unlike one about a rounded mean, it is exactly 0
 *  for identical rows and exactly singular for rows that differ by a common pattern, whatever their offset. */
function differenceCovariance(rows: readonly (readonly number[])[]): Matrix {
  const first = rows[0] ?? [];
  const differences = rows.map((row) => row.map((value, column) => value - (first[column] ?? 0)));
  return biasedCovariance(differences, meanOf(differences));
}

/** Whether a column is constant to rounding: its spread within a few units in the last place of its largest magnitude. */
function hasConstantColumn(rows: readonly (readonly number[])[], covariance: Matrix): boolean {
  return covariance.some((row, j) => {
    const magnitude = rows.reduce((most, values) => Math.max(most, Math.abs(values[j] ?? 0)), 0);
    return Math.sqrt(Math.max(row[j] ?? 0, 0)) <= CONSTANT_SPREAD_UNITS * Number.EPSILON * magnitude;
  });
}

/** Whether the covariance's correlations are singular: an eigenvalue at or below N·ε times the largest, the columns on one scale. */
function hasDependentColumns(covariance: Matrix): boolean {
  const scales = covariance.map((row, j) => Math.sqrt(row[j] ?? 0));
  const correlation = covariance.map((row, i) => row.map((value, j) => value / ((scales[i] ?? 1) * (scales[j] ?? 1))));
  const eigen = symmetricEigen(correlation);
  if (isSpreadsheetErrorValue(eigen)) return true;
  const largest = eigen.values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  return (eigen.values[0] ?? 0) <= correlation.length * Number.EPSILON * largest;
}

/** Whether a support is singular once each column is put on its own scale: a constant column, or columns that are linearly
 *  dependent. A covariance merely small in one direction, as of a column of tiny values, is not. */
export function isSingularSupport(rows: readonly (readonly number[])[]): boolean {
  const covariance = differenceCovariance(rows);
  return hasConstantColumn(rows, covariance) || hasDependentColumns(covariance);
}
