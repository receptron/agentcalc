/**
 * IMPUTE: not an Excel function; it fills the missing cells of a table as scikit-learn's SimpleImputer,
 * KNNImputer and IterativeImputer do. The rule lives in impute-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { NUM_ERROR, VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { booleanArg, cellGrid, isLeftOut, optionalNumberArg, type Read } from "./table-args";
import { naFailureAsMissing } from "./naFailureAsMissing";
import { imputed, isImputeMethod, storedImputeRefusal, type ImputeMethod } from "./impute-math";
import { blockWithout, isSparse, storedColumns } from "./cellBlock";
import { oversizedCells } from "./pairSides";
import type { SparseGrid } from "../sparseCells";

const DEFAULT_NEIGHBOURS = 5;

/** The method: "mean" (the default), "median", "most_frequent", "knn" or "iterative", in any case. */
function methodArg(args: string[], context: FunctionContext): Read<ImputeMethod> {
  if (isLeftOut(args, 1)) return "mean";
  const value = context.evaluateFormula(requiredArg(context, args, 1));
  if (isSpreadsheetErrorValue(value)) return value;
  const name = typeof value === "string" ? value.toLowerCase() : "";
  return isImputeMethod(name) ? name : VALUE_ERROR;
}

/** k, the neighbours knn averages: a whole number of at least 1, else #NUM!. */
function neighboursArg(args: string[], context: FunctionContext): Read<number> {
  const k = optionalNumberArg(args, context, 2, DEFAULT_NEIGHBOURS);
  if (isSpreadsheetErrorValue(k)) return k;
  return Number.isInteger(k) && k >= 1 ? k : NUM_ERROR;
}

/** IMPUTE of a table too large to lay out: its body's refusal, the header row left as it is. */
function storedImputed(block: SparseGrid, method: ImputeMethod, hasHeader: boolean): SpreadsheetError {
  const body = blockWithout(block, hasHeader ? 1 : 0, 0);
  return isSparse(body)
    ? storedImputeRefusal(
        body.values,
        storedColumns(body).map((column) => column.values),
        method,
      )
    : NUM_ERROR;
}

// IMPUTE(data, [method], [k], [has_header]): the header row, when there is one, is kept as it is.
const imputeHandler: FunctionHandler = (args, context) => {
  const stored = oversizedCells(requiredArg(context, args, 0), context);
  const grid = stored ?? naFailureAsMissing(() => cellGrid(args, context, 0));
  const [method, k, hasHeader] = [methodArg(args, context), neighboursArg(args, context), booleanArg(args, context, 3, false)];
  if (isSpreadsheetErrorValue(method) || isSpreadsheetErrorValue(k) || isSpreadsheetErrorValue(hasHeader))
    return [method, k, hasHeader].find(isSpreadsheetErrorValue) ?? VALUE_ERROR;
  if (isSparse(grid)) return storedImputed(grid, method, hasHeader);
  const body = imputed(hasHeader ? grid.slice(1) : grid, method, k);
  if (isSpreadsheetErrorValue(body) || !hasHeader) return body;
  return [grid[0] ?? [], ...body];
};

functionRegistry.register({
  name: "IMPUTE",
  handler: imputeHandler,
  minArgs: 1,
  maxArgs: 4,
  description:
    'The table with each missing cell (a blank or #N/A) filled from its column, as scikit-learn\'s imputers: "mean" (default), "median", "most_frequent" (the smallest of those tied; a column of text too), "knn", the mean of the k (default 5) nearest rows by nan_euclidean distance that have the column, or "iterative", each column regressed on the others by BayesianRidge round by round until the fills settle or 10 rounds have run (IterativeImputer\'s defaults); a column with no value is left blank; text is #VALUE! but for most_frequent; spills (not an Excel function)',
  examples: ["IMPUTE(A2:F500)", 'IMPUTE(A1:F500, "knn", 5, TRUE)', 'IMPUTE(A2:C100, "most_frequent")', 'IMPUTE(A2:D300, "iterative")'],
  category: "Statistical",
  spills: true,
});
