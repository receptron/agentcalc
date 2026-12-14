/**
 * PARTIAL.CORREL(x, y, covariates, [method]) and CORREL.CI(x, y, [confidence], [alternative]): not Excel
 * functions. The rules live in partial-correlation-math.ts and fisher-interval-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { NA_ERROR, NUM_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { correlation } from "./analysis-math";
import { completeRows, firstErrorCell, type CompleteRows } from "./completeRows";
import { fisherInterval } from "./fisher-interval-math";
import { FISHER_ALTERNATIVES } from "./fisher-exact-math";
import { PARTIAL_METHODS, partialCorrelation, partialCorrelationTable } from "./partial-correlation-math";
import { pairsFrom } from "./statistical-analysis";
import { cellGrid, optionalNumberArg } from "./table-args";
import { wordArg } from "./wordArg";

const DEFAULT_CONFIDENCE = 0.95;

/** x, y and the covariates side by side, one row per observation: the first error cell of x, then y, then the
 *  covariates is the answer, and x, y or covariates of another length #N/A. */
function observations(args: string[], context: FunctionContext): CompleteRows | SpreadsheetError {
  const [xs, ys] = [cellGrid(args, context, 0).flat(), cellGrid(args, context, 1).flat()];
  const covariates = cellGrid(args, context, 2);
  const failed = firstErrorCell([xs, ys]) ?? firstErrorCell(covariates);
  if (failed) return failed;
  if (ys.length !== xs.length || covariates.length !== xs.length) return NA_ERROR;
  const table: CellArray = xs.map((x, row): CellValue[] => [x, ys[row] ?? "", ...(covariates[row] ?? [])]);
  return completeRows(table);
}

const partialCorrelationHandler: FunctionHandler = (args, context) => {
  const read = observations(args, context);
  if (isSpreadsheetErrorValue(read)) return read;
  const method = wordArg(args, context, 3, PARTIAL_METHODS, "pearson");
  if (isSpreadsheetErrorValue(method)) return method;
  const result = partialCorrelation(read.rows, read.width, method);
  return isSpreadsheetErrorValue(result) ? result : partialCorrelationTable(result);
};

// CORREL.CI: lower and upper in a row; confidence strictly between 0 and 1, else #NUM!.
const correlationIntervalHandler: FunctionHandler = (args, context) => {
  const pairs = pairsFrom(args, context);
  if (!("ys" in pairs)) return pairs;
  const confidence = optionalNumberArg(args, context, 2, DEFAULT_CONFIDENCE);
  if (isSpreadsheetErrorValue(confidence)) return confidence;
  const alternative = wordArg(args, context, 3, FISHER_ALTERNATIVES, "two-sided");
  if (isSpreadsheetErrorValue(alternative)) return alternative;
  if (!(confidence > 0 && confidence < 1)) return NUM_ERROR;
  const r = correlation(pairs);
  return isSpreadsheetErrorValue(r) ? r : [fisherInterval(r, pairs.ys.length, confidence, alternative)];
};

[
  {
    name: "PARTIAL.CORREL",
    handler: partialCorrelationHandler,
    minArgs: 3,
    maxArgs: 4,
    spills: true,
    description:
      'Spills n, r, the 95% interval and the two-sided p of the correlation of x and y with the covariates (one column each) held fixed, "pearson" (the default) or "spearman", as pingouin\'s partial_corr (not an Excel function)',
    examples: ["PARTIAL.CORREL(B2:B200, C2:C200, D2:E200)", 'PARTIAL.CORREL(B2:B200, C2:C200, D2:D200, "spearman")'],
  },
  {
    name: "CORREL.CI",
    handler: correlationIntervalHandler,
    minArgs: 2,
    maxArgs: 4,
    spills: true,
    description:
      'Returns the lower and upper limits of the confidence interval of Pearson\'s r by Fisher\'s z, at confidence 0.95 by default, "two-sided" (the default), "less" or "greater", as scipy.stats.pearsonr; spills a row (not an Excel function)',
    examples: ["CORREL.CI(B2:B200, C2:C200)", 'CORREL.CI(B2:B200, C2:C200, 0.9, "greater")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
