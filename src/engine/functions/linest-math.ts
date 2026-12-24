/**
 * Least squares over several x variables, as LINEST, LOGEST, TREND and GROWTH fit it: the design
 * (a constant column first when there is one, then each x) is orthogonalised column by column, and
 * a column that adds nothing to the ones before it — an x collinear with them — is left out, with
 * a coefficient and standard error of 0 and one more degree of freedom, as Excel documents.
 */

import { isRangeNumber } from "../numericCoercion";
import { toNumber } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, REF_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { addsToFit } from "./collinearity";
import type { ReferenceSize } from "./oversizedBlock";
import { dot, projectedOut } from "./projection";
import { sampleMean } from "./sampleMean";
import { withinUnitInterval } from "./unitInterval";

/** The data of a fit: y, and each x variable as a column of the same length. `byRows` says the
 *  variables were read as rows (known_y a row), so a prediction for several x answers a row. */
export interface RegressionData {
  ys: number[];
  columns: number[][];
  byRows: boolean;
}

/** A fit: one coefficient per x variable (0 for one left out), the constant (0 without one), and
 *  the inverse of the normal matrix's diagonal for each kept column, which the standard errors need. */
export interface Regression {
  coefficients: number[];
  intercept: number;
  kept: boolean[];
  /** (XᵀX)⁻¹ᵢᵢ for each x variable (0 for one left out), and for the constant (null without one). */
  inverseDiagonal: number[];
  interceptInverseDiagonal: number | null;
  withConstant: boolean;
  /** Each y less its fitted value, as the projection leaves it. */
  residuals: number[];
}

const norm = (vector: number[]): number => Math.sqrt(dot(vector, vector));

/** The cells' numbers, or #VALUE! for a cell that is not a number, digit text and an error cell included (regressionFailure.ts). */
const numbersOf = (cells: CellValue[]): number[] | SpreadsheetError => (cells.every(isRangeNumber) ? cells.map(toNumber) : VALUE_ERROR);

const columnsOf = (grid: CellValue[][]): CellValue[][] => Array.from({ length: grid[0]?.length ?? 0 }, (_, col) => grid.map((row) => row[col] ?? ""));

/** How known_x lays out its variables beside known_y: one variable of y's own shape, one per column
 *  (y one column), one per row (y one row), or null for a shape that fits none. */
type XLayout = "sameShape" | "columns" | "rows";

function xLayout(height: number, width: number, xHeight: number, xWidth: number): XLayout | null {
  if (xHeight === height && xWidth === width) return "sameShape";
  if (width === 1 && xHeight === height) return "columns";
  return height === 1 && xWidth === width ? "rows" : null;
}

/** A table argument as a fit reads it: its cells, or the size of a reference too large to lay out (oversizedBlock.ts). */
export type TableRead = CellValue[][] | ReferenceSize;

export const isOversizedTable = (table: TableRead): table is ReferenceSize => !Array.isArray(table);

/** What `regressionData` answers where known_x is too large to lay out, in its order: known_y's cells, known_x's shape,
 *  then known_x's cells, which no fit lays out: #NUM!, the layout cap. */
export function oversizedXError(yGrid: CellValue[][], x: ReferenceSize): SpreadsheetError {
  const ys = numbersOf(yGrid.flat());
  if (isSpreadsheetErrorValue(ys)) return ys;
  return xLayout(yGrid.length, yGrid[0]?.length ?? 0, x.rows, x.columns) === null ? REF_ERROR : NUM_ERROR;
}

/** known_y and known_x read as Excel reads them: x of y's own shape is one variable; with y one
 *  column, each column of x is a variable (one row per y); with y one row, each row of x is. x left
 *  out is 1, 2, 3, …. Any other shape of x is #REF!, before its cells are read; a cell that is not a
 *  number, an error included, is #VALUE!. */
export function regressionData(yGrid: CellValue[][], xGrid: CellValue[][] | null): RegressionData | SpreadsheetError {
  const height = yGrid.length;
  const width = yGrid[0]?.length ?? 0;
  const ys = numbersOf(yGrid.flat());
  if (isSpreadsheetErrorValue(ys)) return ys;
  const byRows = height === 1 && width > 1;
  if (xGrid === null) return { ys, columns: [ys.map((_, index) => index + 1)], byRows };
  const layout = xLayout(height, width, xGrid.length, xGrid[0]?.length ?? 0);
  if (layout === null) return REF_ERROR;
  const xCells = numbersOf(xGrid.flat());
  if (isSpreadsheetErrorValue(xCells)) return xCells;
  if (layout === "sameShape") return { ys, columns: [xCells], byRows };
  if (layout === "columns") return { ys, columns: columnsOf(xGrid).map((column) => column.map(toNumber)), byRows: false };
  return { ys, columns: xGrid.map((row) => row.map(toNumber)), byRows: true };
}

export interface Orthogonalised {
  /** An orthogonal basis of the kept columns, not normalised, with each one's squared length, and R,
   *  unit upper triangular, with design = basis·R. Leaving the basis unnormalised keeps the
   *  arithmetic to ratios, so exact data (y = 2x) fits exactly, with no square root's rounding. */
  basis: number[][];
  squaredLengths: number[];
  r: number[][];
  kept: boolean[];
}

/** A column's size about its mean: what is left after the constant, the first column of a design
 *  with one. The constant itself, and every column of a design without one, has its own size. */
function spreadOf(column: number[], place: number, withConstant: boolean, result: Orthogonalised): number {
  if (!withConstant || place === 0) return norm(column);
  return norm(projectedOut(result.basis.slice(0, 1), result.squaredLengths.slice(0, 1), column).residual);
}

/** Modified Gram–Schmidt over the design's columns, leaving out each column collinear with those kept before it. */
export function orthogonalise(design: number[][], withConstant: boolean): Orthogonalised {
  const result: Orthogonalised = { basis: [], squaredLengths: [], r: [], kept: [] };
  design.forEach((column, place) => {
    const { shares, residual } = projectedOut(result.basis, result.squaredLengths, column);
    const sizes = { left: norm(residual), spread: spreadOf(column, place, withConstant, result), whole: norm(column) };
    const keep = addsToFit(sizes, column.length, result.basis.length);
    result.kept.push(keep);
    if (!keep) return;
    result.r.forEach((row, index) => row.push(shares[index] ?? 0));
    result.r.push([...result.basis.map(() => 0), 1]);
    result.basis.push(residual);
    result.squaredLengths.push(dot(residual, residual));
  });
  return result;
}

/** The inverse of a unit upper-triangular matrix, by back substitution. */
export function unitUpperInverse(r: number[][]): number[][] {
  const size = r.length;
  const inverse = r.map((_, row) => Array.from({ length: size }, (_cell, col): number => (row === col ? 1 : 0)));
  Array.from({ length: size }, (_, offset) => size - 1 - offset).forEach((row) => {
    Array.from({ length: size - row - 1 }, (_, step) => row + 1 + step).forEach((col) => {
      const known = Array.from({ length: col - row }, (_, step) => row + 1 + step).reduce((sum, k) => sum + (r[row]?.[k] ?? 0) * (inverse[k]?.[col] ?? 0), 0);
      const target = inverse[row];
      if (target) target[col] = -known;
    });
  });
  return inverse;
}

/** The least-squares fit of y on the columns, with a constant or through the origin. The constant's
 *  column is 1s unless another is given (√w for weighted least squares). */
export function fitRegression({ ys, columns }: RegressionData, withConstant: boolean, constant?: readonly number[]): Regression {
  const design = withConstant ? [constant ? [...constant] : ys.map(() => 1), ...columns] : columns;
  const { basis, squaredLengths, r, kept } = orthogonalise(design, withConstant);
  const { shares, residual } = projectedOut(basis, squaredLengths, ys);
  const inverse = unitUpperInverse(r);
  const solution = inverse.map((row) => dot(row, shares));
  // (XᵀX)⁻¹ = R⁻¹·D⁻¹·R⁻ᵀ, D the basis' squared lengths.
  const diagonal = inverse.map((row) => row.reduce((sum, value, index) => sum + (value * value) / (squaredLengths[index] ?? 1), 0));
  // Spread each kept column's value back to its place in the design; a column left out has 0.
  const keptPlaces = kept.flatMap((isKept, place) => (isKept ? [place] : []));
  const byPlace = (values: number[]): number[] => design.map((_, place) => values[keptPlaces.indexOf(place)] ?? 0);
  const [coefficientsByPlace, diagonalByPlace] = [byPlace(solution), byPlace(diagonal)];
  const offset = withConstant ? 1 : 0;
  return {
    coefficients: coefficientsByPlace.slice(offset),
    intercept: withConstant ? (coefficientsByPlace[0] ?? 0) : 0,
    kept: kept.slice(offset),
    inverseDiagonal: diagonalByPlace.slice(offset),
    interceptInverseDiagonal: withConstant ? (diagonalByPlace[0] ?? 0) : null,
    withConstant,
    residuals: residual,
  };
}

/** The fitted value at one set of x values, one per variable. */
export const predict = (fit: Regression, xs: number[]): number => fit.intercept + dot(fit.coefficients, xs);

/** Each y the fit predicts at the data's own x: y less its residual. Summing the constant and each
 *  coefficient times x would cancel terms far larger than y when x is far from 0. */
const fittedValues = (fit: Regression, { ys }: RegressionData): number[] => ys.map((y, row) => y - (fit.residuals[row] ?? 0));

const sumOfSquares = (values: number[]): number => dot(values, values);

/** A ratio that has no value when its denominator is 0: #NUM!. */
const ratio = (numerator: number, denominator: number): number | SpreadsheetError => (denominator === 0 ? NUM_ERROR : numerator / denominator);

// ssreg + ssresid = sstotal for a least-squares fit, so r² is at most 1; an exact fit can round past it.
function rSquaredOf(ssreg: number, sstotal: number): number | SpreadsheetError {
  const share = ratio(ssreg, sstotal);
  return isSpreadsheetErrorValue(share) ? share : withinUnitInterval(share);
}

/** LINEST's table: the coefficients from the last x to the first, then the constant; with `stats`,
 *  four more rows — their standard errors, r² and the standard error of y, F and the degrees of
 *  freedom, the regression and residual sums of squares — with #N/A where a row has no more values. */
export function linestTable(fit: Regression, data: RegressionData, stats: boolean): CellValue[][] {
  const width = fit.coefficients.length + 1;
  const coefficients = [...fit.coefficients.toReversed(), fit.intercept];
  if (!stats) return [coefficients];
  const fitted = fittedValues(fit, data);
  const mean = sampleMean(data.ys);
  const ssresid = sumOfSquares(fit.residuals);
  const ssreg = sumOfSquares(fit.withConstant ? fitted.map((value) => value - mean) : fitted);
  const sstotal = sumOfSquares(fit.withConstant ? data.ys.map((y) => y - mean) : data.ys);
  const keptCount = fit.kept.filter(Boolean).length;
  const df = data.ys.length - keptCount - (fit.withConstant ? 1 : 0);
  const variance = ratio(ssresid, df);
  const sey = isSpreadsheetErrorValue(variance) ? variance : Math.sqrt(variance);
  const errorOf = (inverseDiagonal: number, isKept: boolean): CellValue => {
    if (!isKept) return 0;
    return isSpreadsheetErrorValue(sey) ? sey : sey * Math.sqrt(inverseDiagonal);
  };
  const errors = fit.coefficients.map((_, index) => errorOf(fit.inverseDiagonal[index] ?? 0, fit.kept[index] ?? false)).toReversed();
  const interceptError = fit.interceptInverseDiagonal === null ? NA_ERROR : errorOf(fit.interceptInverseDiagonal, true);
  const regressionMeanSquare = ratio(ssreg, keptCount);
  const f = isSpreadsheetErrorValue(regressionMeanSquare) || isSpreadsheetErrorValue(variance) ? NUM_ERROR : ratio(regressionMeanSquare, variance);
  const padded = (values: CellValue[]): CellValue[] => [...values, ...Array.from({ length: width - values.length }, () => NA_ERROR)];
  return [coefficients, [...errors, interceptError], padded([rSquaredOf(ssreg, sstotal), sey]), padded([f, df]), padded([ssreg, ssresid])];
}
