/**
 * PCA: principal components of a table's complete rows, as scikit-learn's PCA answers them on data centred
 * (and, when standardizing, divided by each column's sample standard deviation): the eigenvalues of the
 * correlation or covariance matrix in descending order, the unit eigenvectors as loadings and the data's
 * projections as scores. Each component is turned so that its loading of largest magnitude is positive.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { mean } from "./analysis-math";
import { alignedRows, type CompleteRows } from "./completeRows";
import { symmetricEigen } from "./eigen-math";
import { dot, transpose } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";

export const PCA_PARTS = ["summary", "loadings", "scores"] as const;
type PcaPart = (typeof PCA_PARTS)[number];

const SUMMARY_HEADER: readonly string[] = ["component", "eigenvalue", "variance ratio", "cumulative ratio"];

export interface Components {
  /** Descending, one per column of the data, none below 0. */
  eigenvalues: number[];
  /** columns × columns, the unit eigenvector of eigenvalues[j] in column j. */
  loadings: Matrix;
}

/** One column less its mean, and divided by its sample standard deviation when `standardize`; #DIV/0! for a
 *  constant column then. */
function centredColumn(values: readonly number[], standardize: boolean): number[] | SpreadsheetError {
  const centre = mean([...values]);
  const deviations = values.map((value) => value - centre);
  if (!standardize) return deviations;
  if (values.every((value) => value === values[0])) return DIV_ZERO_ERROR;
  const spread = Math.sqrt(dot(deviations, deviations) / (values.length - 1));
  return deviations.map((deviation) => deviation / spread);
}

/** The rows centred (and scaled) column by column, laid out as rows again; #DIV/0! for fewer than two rows. */
export function centredData(rows: Matrix, standardize: boolean): Matrix | SpreadsheetError {
  if (rows.length < 2) return DIV_ZERO_ERROR;
  const columns = transpose(rows).map((column) => centredColumn(column, standardize));
  const failed = columns.find((column): column is SpreadsheetError => isSpreadsheetErrorValue(column));
  return failed ?? transpose(columns.filter((column): column is number[] => !isSpreadsheetErrorValue(column)));
}

/** ZᵀZ / (n − 1): the sample covariance of centred data, its correlation when the data are standardized. */
export function dispersionMatrix(centred: Matrix): Matrix | SpreadsheetError {
  const columns = transpose(centred);
  const matrix = columns.map((left) => columns.map((right) => dot(left, right) / (centred.length - 1)));
  return matrix.flat().every(Number.isFinite) ? matrix : NUM_ERROR;
}

/** The eigen decomposition of a dispersion matrix in descending order, a rounding below 0 read as 0. */
export function components(dispersion: Matrix): Components | SpreadsheetError {
  const eigen = symmetricEigen(dispersion);
  if (isSpreadsheetErrorValue(eigen)) return eigen;
  return { eigenvalues: eigen.values.map((value) => Math.max(value, 0)).toReversed(), loadings: eigen.vectors.map((row) => row.toReversed()) };
}

/** The first `count` columns of each row. */
const leadingColumns = (matrix: Matrix, count: number): Matrix => matrix.map((row) => row.slice(0, count));

/** A header row, then per component its name, eigenvalue, share of the total and running share. */
export function summaryTable(eigenvalues: readonly number[], count: number): CellArray | SpreadsheetError {
  const total = eigenvalues.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return DIV_ZERO_ERROR;
  const ratios = eigenvalues.slice(0, count).map((value) => value / total);
  const sum = { value: 0 };
  const running = ratios.map((ratio) => (sum.value += ratio));
  return [[...SUMMARY_HEADER], ...ratios.map((ratio, index) => [`PC${index + 1}`, eigenvalues[index] ?? 0, ratio, running[index] ?? 0])];
}

/** Each centred row's projection on the first `count` loadings. */
export const scoreRows = (centred: Matrix, loadings: Matrix, count: number): Matrix => {
  const vectors = transpose(leadingColumns(loadings, count));
  return centred.map((row) => vectors.map((vector) => dot(row, vector)));
};

/** Names `prefix`1 … `prefix`count. */
export const numberedNames = (prefix: string, count: number): string[] => Array.from({ length: count }, (_, index) => `${prefix}${index + 1}`);

/** A block with `rowNames` beside it and `columnNames` above, when there are row names; else the block alone. */
export function namedBlock(block: CellArray, columnNames: readonly CellValue[], rowNames: readonly CellValue[] | undefined): CellArray {
  if (!rowNames) return block;
  return [["", ...columnNames], ...block.map((row, index) => [rowNames[index] ?? "", ...row])];
}

export interface PcaRequest {
  data: CompleteRows;
  /** Truncated already; undefined for every component. */
  count: number | undefined;
  standardize: boolean;
  part: PcaPart;
  /** The columns' names, when the table has a header row. */
  names: readonly CellValue[] | undefined;
}

interface Fitted {
  centred: Matrix;
  components: Components;
  count: number;
}

/** The centred data, its components and how many to keep: #DIV/0! for fewer than two rows, then #NUM! for a
 *  count below 1 or past min(rows, columns), before the data's own errors. */
function fitted({ data, count, standardize }: PcaRequest): Fitted | SpreadsheetError {
  if (data.rows.length < 2) return DIV_ZERO_ERROR;
  const kept = count ?? Math.min(data.rows.length, data.width);
  if (kept < 1 || kept > Math.min(data.rows.length, data.width)) return NUM_ERROR;
  const centred = centredData(data.rows, standardize);
  if (isSpreadsheetErrorValue(centred)) return centred;
  const dispersion = dispersionMatrix(centred);
  const found = isSpreadsheetErrorValue(dispersion) ? dispersion : components(dispersion);
  return isSpreadsheetErrorValue(found) ? found : { centred, components: found, count: kept };
}

/** PCA's answer for the part asked. */
export function pcaTable(request: PcaRequest): CellArray | SpreadsheetError {
  const fit = fitted(request);
  if (isSpreadsheetErrorValue(fit)) return fit;
  const names = numberedNames("PC", fit.count);
  if (request.part === "summary") return summaryTable(fit.components.eigenvalues, fit.count);
  if (request.part === "loadings") return namedBlock(leadingColumns(fit.components.loadings, fit.count), names, request.names);
  const scores = alignedRows(scoreRows(fit.centred, fit.components.loadings, fit.count), request.data, fit.count);
  return request.names && !isSpreadsheetErrorValue(scores) ? [names, ...scores] : scores;
}
