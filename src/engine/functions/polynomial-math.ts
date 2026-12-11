/**
 * The rules of POLYFIT, POLYVAL, POLYROOTS, POLYDER and POLYINT, as numpy.polynomial.polynomial's polyfit,
 * polyval, polyroots, polyder and polyint compute them. Coefficients run lowest degree first. Pure.
 */

import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { Complex } from "./complexNumber";
import { generalEigenvalues } from "./general-eigen-math";
import { euclidean, transpose } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";
import { minimumNormSolution } from "./pseudo-inverse-math";

export interface FitPoints {
  xs: readonly number[];
  ys: readonly number[];
  /** One per point, multiplying its row of the least-squares system (numpy's w); undefined for all 1. */
  weights?: readonly number[];
}

const isWholeAtLeastZero = (value: number): boolean => Number.isInteger(value) && value >= 0;

const allFinite = (values: readonly number[]): number[] | SpreadsheetError => (values.every(Number.isFinite) ? [...values] : NUM_ERROR);

/** polyval: Horner's rule from the highest coefficient down, as numpy sums it. */
export const polynomialAt = (coefficients: readonly number[], x: number): number => coefficients.reduceRight((sum, coefficient) => coefficient + sum * x, 0);

/** Why the points cannot be fitted with `degree`, or null. */
function fitError({ xs, ys, weights }: FitPoints, degree: number): SpreadsheetError | null {
  if (xs.length !== ys.length || (weights !== undefined && weights.length !== xs.length)) return NA_ERROR;
  return isWholeAtLeastZero(degree) && degree < new Set(xs).size ? null : NUM_ERROR;
}

/** polyvander's columns 1, x, x², … up to `degree`, each power the one before times x, as numpy builds them. */
const vandermondeColumns = (xs: readonly number[], degree: number): number[][] =>
  Array.from({ length: degree }).reduce<number[][]>((columns) => [...columns, xs.map((x, i) => (columns.at(-1)?.[i] ?? 1) * x)], [xs.map(() => 1)]);

/** polyfit: least squares on the weighted Vandermonde columns each scaled to unit length, singular values
 *  at or below len(x)·ε of the largest taken as zero (numpy's default rcond). */
export function polynomialFit(points: FitPoints, degree: number): number[] | SpreadsheetError {
  const error = fitError(points, degree);
  if (error) return error;
  const weights = points.weights ?? points.xs.map(() => 1);
  const columns = vandermondeColumns(points.xs, degree).map((column) => column.map((value, i) => value * (weights[i] ?? 1)));
  const scales = columns.map((column) => euclidean(column) || 1);
  const scaled = columns.map((column, power) => column.map((value) => value / (scales[power] ?? 1)));
  const rhs = points.ys.map((y, i) => y * (weights[i] ?? 1));
  const solution = minimumNormSolution(transpose(scaled), rhs, points.xs.length * Number.EPSILON);
  return isSpreadsheetErrorValue(solution) ? solution : allFinite(solution.map((value, power) => value / (scales[power] ?? 1)));
}

/** The coefficients without their trailing (highest-degree) zeros, one kept at least, as numpy trims them. */
export function trimmed(coefficients: readonly number[]): number[] {
  const last = coefficients.findLastIndex((value) => value !== 0);
  return coefficients.slice(0, Math.max(last, 0) + 1);
}

/** numpy's polycompanion turned end for end ([::-1, ::-1]), as polyroots hands it to eigvals. */
function rotatedCompanion(coefficients: readonly number[]): Matrix {
  const n = coefficients.length - 1;
  const leading = coefficients[n] ?? 1;
  const companion = Array.from({ length: n }, (_, row) =>
    Array.from({ length: n }, (_cell, col) => (col === n - 1 ? -(coefficients[row] ?? 0) / leading : 0) + (row === col + 1 ? 1 : 0)),
  );
  return companion.toReversed().map((row) => row.toReversed());
}

/** polyroots: #NUM! for all-zero coefficients, #N/A for a constant; degree 1 is −c₀/c₁; higher degrees the
 *  eigenvalues of the companion matrix, sorted by real part, then imaginary part. */
export function polynomialRoots(coefficients: readonly number[]): Complex[] | SpreadsheetError {
  const c = trimmed(coefficients);
  if (c.length === 1) return c[0] === 0 ? NUM_ERROR : NA_ERROR;
  if (c.length === 2) {
    const root = -(c[0] ?? 0) / (c[1] ?? 1);
    return Number.isFinite(root) ? [{ re: root, im: 0 }] : NUM_ERROR;
  }
  return generalEigenvalues(rotatedCompanion(c));
}

/** One derivative: j·cⱼ at j − 1. */
const derivative = (c: readonly number[]): number[] => c.slice(1).map((value, j) => (j + 1) * value);

/** polyder: m derivatives, [0] once m reaches the length; #NUM! for an m that is not a whole number ≥ 0. */
export function polynomialDerivative(coefficients: readonly number[], m: number): number[] | SpreadsheetError {
  if (!isWholeAtLeastZero(m)) return NUM_ERROR;
  if (m >= coefficients.length) return [0];
  return allFinite(Array.from({ length: m }).reduce<number[]>((c) => derivative(c), [...coefficients]));
}

/** One antiderivative with value `constant` at 0; the zero polynomial [0] integrates to [constant], as numpy. */
function antiderivative(c: readonly number[], constant: number): number[] {
  if (c.length === 1 && c[0] === 0) return [constant];
  return [constant, ...c.map((value, j) => value / (j + 1))];
}

/** polyint with lower bound 0: m antiderivatives, the i-th taking constants[i] (0 past the list); #NUM! for
 *  an m that is not a whole number ≥ 0 or more constants than m. */
export function polynomialIntegral(coefficients: readonly number[], m: number, constants: readonly number[]): number[] | SpreadsheetError {
  if (!isWholeAtLeastZero(m) || constants.length > m) return NUM_ERROR;
  return allFinite(Array.from({ length: m }).reduce<number[]>((c, _, i) => antiderivative(c, constants[i] ?? 0), [...coefficients]));
}
