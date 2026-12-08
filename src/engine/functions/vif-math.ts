/**
 * VIF's rule: each variable's variance inflation factor, 1 / (1 − R²) of the variable regressed on
 * the others with a constant, as statsmodels' variance_inflation_factor over add_constant(X).
 */

import { DIV_ZERO_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { sumOfSquaredDeviations } from "./analysis-math";
import { fitRegression } from "./linest-math";
import { scaledRegression } from "./linestScale";
import { dot } from "./projection";

/** One variable's factor, SST / SSE of its regression on the others. A variable the others (with
 *  the constant) explain, as LINEST would leave it out after them, has R² = 1: #DIV/0!. */
function inflationOf(column: number[], others: number[][]): number | SpreadsheetError {
  const collinear = !(fitRegression(scaledRegression({ ys: column, columns: [...others, column], byRows: false }).data, true).kept.at(-1) ?? false);
  if (collinear) return DIV_ZERO_ERROR;
  const { data } = scaledRegression({ ys: column, columns: others, byRows: false });
  const { residuals } = fitRegression(data, true);
  return sumOfSquaredDeviations(data.ys) / dot(residuals, residuals);
}

/** VIF: each variable's factor, in order. */
export const varianceInflation = (columns: number[][]): (number | SpreadsheetError)[] =>
  columns.map((column, index) =>
    inflationOf(
      column,
      columns.filter((_, other) => other !== index),
    ),
  );
