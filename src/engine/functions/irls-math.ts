/**
 * What iteratively reweighted least squares fits share: a design with a constant column first, the
 * weighted least-squares coefficients over it (LINEST's own orthogonalisation of the rows times √w),
 * the residuals at given coefficients, and (XᵀX)⁻¹ of the unweighted design.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { fitRegression } from "./linest-math";
import { inverse, type Matrix } from "./matrix-math";
import { dot } from "./projection";

/** The data of a fit: y, and the design's columns, the constant (1s) first. */
export interface DesignData {
  ys: number[];
  design: number[][];
}

/** y over x columns with a constant column first. */
export const withConstantColumn = (ys: number[], columns: readonly number[][]): DesignData => ({ ys, design: [ys.map(() => 1), ...columns] });

/** The design's row at one observation. */
export const designRow = (design: readonly number[][], row: number): number[] => design.map((column) => column[row] ?? 0);

/** Each y less x·beta. */
export const residualsAt = ({ ys, design }: DesignData, beta: readonly number[]): number[] => ys.map((y, row) => y - dot(designRow(design, row), beta));

const times = (values: readonly number[], roots: readonly number[]): number[] => values.map((value, row) => value * (roots[row] ?? 0));

/** The coefficients minimising Σ w (y − x·beta)², the constant first; #NUM! when the weighted design's
 *  columns are collinear, so there is no single answer. */
export function weightedCoefficients({ ys, design }: DesignData, weights: readonly number[]): number[] | SpreadsheetError {
  const roots = weights.map(Math.sqrt);
  const columns = design.slice(1).map((column) => times(column, roots));
  const fit = fitRegression({ ys: times(ys, roots), columns, byRows: false }, true, roots);
  return fit.kept.every(Boolean) ? [fit.intercept, ...fit.coefficients] : NUM_ERROR;
}

/** (XᵀX)⁻¹ of the design, or #NUM! when it is singular. */
export function normalInverse(design: readonly number[][]): Matrix | SpreadsheetError {
  const normal = design.map((left) => design.map((right) => dot(left, right)));
  const answer = inverse(normal);
  return isSpreadsheetErrorValue(answer) ? NUM_ERROR : answer;
}

/** The quadratic form aᵀ·M·a. */
export const quadraticForm = (matrix: Matrix, vector: readonly number[]): number =>
  matrix.reduce((sum, row, i) => sum + (vector[i] ?? 0) * dot(row, vector), 0);
