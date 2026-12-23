/**
 * The precision MinCovDet weighs distances by, and the supports the engine refuses as singular. Pure.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { symmetricEigen } from "./eigen-math";
import type { Matrix } from "./matrix-math";
import { logDeterminant } from "./mixedlm-likelihood-math";
import { compensatedDot } from "./compensatedDot";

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

/** `value` times 2^power, in two halves so a power past a double's exponent range still scales exactly. */
export function timesPowerOfTwo(value: number, power: number): number {
  const half = Math.trunc(power / 2);
  return value * 2 ** half * 2 ** (power - half);
}

/** The power of two that brings a column's largest magnitude to about one, keeping its products in compensatedDot's exact range. */
function unitPower(values: readonly number[]): number {
  const largest = values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  return largest > 0 ? -Math.floor(Math.log2(largest)) : 0;
}

interface RankCovariance {
  readonly covariance: Matrix;
  readonly powers: readonly number[];
}

/** The covariance for the rank test: each column's differences from the first row scaled by a power of two and centred, every sum
 *  carried in twice a double's precision, so identical rows give exactly 0 and dependent ones a singular matrix at any offset or scale. */
function rankCovariance(rows: readonly (readonly number[])[]): RankCovariance {
  const ones = rows.map(() => 1);
  const differences = (rows[0] ?? []).map((anchor, column) => rows.map((row) => (row[column] ?? 0) - anchor));
  const powers = differences.map(unitPower);
  const centred = differences.map((values, column) => {
    const scaled = values.map((value) => timesPowerOfTwo(value, powers[column] ?? 0));
    const mean = compensatedDot(scaled, ones) / rows.length;
    return scaled.map((value) => value - mean);
  });
  return { covariance: centred.map((left) => centred.map((right) => compensatedDot(left, right) / rows.length)), powers };
}

/** Whether a column is constant to rounding: its spread within a few units in the last place of its largest magnitude. */
function hasConstantColumn(rows: readonly (readonly number[])[], { covariance, powers }: RankCovariance): boolean {
  return covariance.some((row, j) => {
    const magnitude = rows.reduce((most, values) => Math.max(most, Math.abs(values[j] ?? 0)), 0);
    return Math.sqrt(Math.max(row[j] ?? 0, 0)) <= CONSTANT_SPREAD_UNITS * Number.EPSILON * timesPowerOfTwo(magnitude, powers[j] ?? 0);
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
  const rank = rankCovariance(rows);
  return hasConstantColumn(rows, rank) || hasDependentColumns(rank.covariance);
}

/** The covariance's log determinant; when one shared scale underflows a diagonal, retried with each axis brought near one by its
 *  own power of two, whose exact factors are taken back out. */
export function supportLogDeterminant(covariance: Matrix): number | null {
  const direct = logDeterminant(covariance);
  if (direct !== null && Number.isFinite(direct)) return direct;
  const powers = covariance.map((row, i) => ((row[i] ?? 0) > 0 ? -Math.round(Math.log2(row[i] ?? 0) / 2) : 0));
  const scaled = covariance.map((row, i) => row.map((value, j) => timesPowerOfTwo(timesPowerOfTwo(value, powers[i] ?? 0), powers[j] ?? 0)));
  const inner = logDeterminant(scaled);
  return inner === null ? null : inner - 2 * Math.LN2 * powers.reduce((sum, power) => sum + power, 0);
}
