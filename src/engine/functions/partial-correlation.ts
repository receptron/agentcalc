/**
 * PARTIAL.CORREL(x, y, covariates, [method]) and CORREL.CI(x, y, [confidence], [alternative]): not Excel
 * functions. The rules live in partial-correlation-math.ts and fisher-interval-math.ts.
 */

import { blankAwareRangeReader, functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { NA_ERROR, NUM_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { correlation } from "./analysis-math";
import { pairedSides, pairSide, valuesOf, type PairSide } from "./pairSides";
import { completeRows, type CompleteRows } from "./completeRows";
import { blockCount, blockFirstError, blockHeight, isSparse, type CellBlock } from "./cellBlock";
import { sharperComplement } from "./correlation-complement-math";
import { fisherInterval } from "./fisher-interval-math";
import { FISHER_ALTERNATIVES } from "./fisher-exact-math";
import { PARTIAL_METHODS, partialCorrelation, partialCorrelationTable } from "./partial-correlation-math";
import type { NumericPairs } from "./numericPairs";
import { cellGridUnlessOversized, optionalNumberArg } from "./table-args";
import { wordArg } from "./wordArg";

const DEFAULT_CONFIDENCE = 0.95;

/** The argument's cells, or its first error cell. Each argument is read only once those before it hold no error,
 *  so a later argument's failing calculation cannot answer for an earlier error. */
function errorFreeGrid(args: string[], context: FunctionContext, index: number): CellBlock | SpreadsheetError {
  const grid = cellGridUnlessOversized(args, context, index);
  return blockFirstError(grid) ?? grid;
}

/** x, y and the covariates side by side, one row per observation: the first error cell of x, then y, then the
 *  covariates is the answer, and x, y or covariates of another length #N/A. */
function observations(args: string[], context: FunctionContext): CompleteRows | SpreadsheetError {
  const xGrid = errorFreeGrid(args, context, 0);
  if (isSpreadsheetErrorValue(xGrid)) return xGrid;
  const yGrid = errorFreeGrid(args, context, 1);
  if (isSpreadsheetErrorValue(yGrid)) return yGrid;
  const covariates = errorFreeGrid(args, context, 2);
  if (isSpreadsheetErrorValue(covariates)) return covariates;
  const count = blockCount(xGrid);
  if (blockCount(yGrid) !== count || blockHeight(covariates) !== count) return NA_ERROR;
  if (isSparse(xGrid) || isSparse(yGrid) || isSparse(covariates)) return NUM_ERROR;
  const [xs, ys] = [xGrid.flat(), yGrid.flat()];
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

/** CORREL's pairs of the first two arguments, as CORREL reads them (a reference too large to lay out as its stored
 *  cells), except that the second side is read only once the first holds no error, so its failing calculation cannot
 *  answer for the first side's error. */
function pairsInOrder(args: string[], context: FunctionContext): NumericPairs | SpreadsheetError {
  const readRaw = blankAwareRangeReader(context);
  const side = (index: number): PairSide => pairSide(requiredArg(context, args, index), context, readRaw);
  const first = side(0);
  const firstError = valuesOf(first).find(isSpreadsheetErrorValue);
  if (firstError !== undefined) return firstError;
  const second = side(1);
  return valuesOf(second).find(isSpreadsheetErrorValue) ?? pairedSides(first, second);
}

// CORREL.CI: lower and upper in a row; confidence strictly between 0 and 1, else #NUM!.
const correlationIntervalHandler: FunctionHandler = (args, context) => {
  const pairs = pairsInOrder(args, context);
  if (isSpreadsheetErrorValue(pairs)) return pairs;
  const confidence = optionalNumberArg(args, context, 2, DEFAULT_CONFIDENCE);
  if (isSpreadsheetErrorValue(confidence)) return confidence;
  const alternative = wordArg(args, context, 3, FISHER_ALTERNATIVES, "two-sided");
  if (isSpreadsheetErrorValue(alternative)) return alternative;
  if (!(confidence > 0 && confidence < 1)) return NUM_ERROR;
  const r = correlation(pairs);
  return isSpreadsheetErrorValue(r) ? r : [fisherInterval(r, pairs.ys.length, confidence, alternative, sharperComplement(pairs, r))];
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
