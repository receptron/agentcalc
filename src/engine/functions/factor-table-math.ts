/**
 * FACTOR.ANALYSIS's answer: the principal-axis fit of the complete rows' correlation matrix, rotated, each
 * factor turned so that its loading of largest magnitude is positive, and the part asked.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import type { CompleteRows } from "./completeRows";
import { principalAxisFactoring, type FactorFit } from "./factor-analysis-math";
import { promax, varimax, type Rotation } from "./factor-rotation-math";
import { transpose, withLeadingPositive } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";
import { centredData, dispersionMatrix, namedBlock, numberedNames } from "./pca-math";

export const FACTOR_PARTS = ["loadings", "communality", "uniqueness"] as const;
type FactorPart = (typeof FACTOR_PARTS)[number];

export interface FactorRequest {
  data: CompleteRows;
  /** Truncated already. */
  count: number;
  rotation: Rotation;
  part: FactorPart;
  /** The columns' names, when the table has a header row. */
  names: readonly CellValue[] | undefined;
}

/** The correlation matrix of the complete rows; #DIV/0! for fewer than two rows or a constant column. */
function correlationOfRows(rows: Matrix): Matrix | SpreadsheetError {
  const standardized = centredData(rows, true);
  return isSpreadsheetErrorValue(standardized) ? standardized : dispersionMatrix(standardized);
}

/** The loadings rotated as asked, each factor's column turned to a positive leading loading. */
function rotatedLoadings(loadings: Matrix, rotation: Rotation): Matrix | SpreadsheetError {
  const rotated = { varimax, promax, none: (unrotated: Matrix) => unrotated }[rotation](loadings);
  return isSpreadsheetErrorValue(rotated) ? rotated : transpose(transpose(rotated).map(withLeadingPositive));
}

/** The principal-axis fit of the request's rows. */
function fitOf({ data, count }: FactorRequest): FactorFit | SpreadsheetError {
  if (data.rows.length >= 2 && count > data.width) return NUM_ERROR;
  const correlation = correlationOfRows(data.rows);
  return isSpreadsheetErrorValue(correlation) ? correlation : principalAxisFactoring(correlation, count);
}

/** One named column of a value per variable. */
const variableColumn = (values: readonly number[], name: string, names: readonly CellValue[] | undefined): CellArray =>
  namedBlock(
    values.map((value) => [value]),
    [name],
    names,
  );

/** FACTOR.ANALYSIS's answer for the part asked. */
export function factorTable(request: FactorRequest): CellArray | SpreadsheetError {
  const fit = fitOf(request);
  if (isSpreadsheetErrorValue(fit)) return fit;
  if (request.part === "communality") return variableColumn(fit.communalities, "communality", request.names);
  if (request.part === "uniqueness")
    return variableColumn(
      fit.communalities.map((value) => 1 - value),
      "uniqueness",
      request.names,
    );
  const loadings = rotatedLoadings(fit.loadings, request.rotation);
  return isSpreadsheetErrorValue(loadings) ? loadings : namedBlock(loadings, numberedNames("F", request.count), request.names);
}
