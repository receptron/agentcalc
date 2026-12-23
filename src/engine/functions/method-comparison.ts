/**
 * BLANDALTMAN, DEMING and PASSING.BABLOK: not Excel functions; agreement between two measurement methods, as R's
 * BlandAltmanLeh computes it and as Passing and Bablok (1983) define their regression. Each series is one row or column of numbers (matrixArg's reading), the two of one
 * length, and arguments are read in order. The rules live in method-comparison-math.ts and deming-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { finiteOrNum, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { matrixArg } from "./matrix";
import { deming } from "./deming-math";
import { blandAltman, DEFAULT_CONFIDENCE, passingBablok, type Estimate } from "./method-comparison-math";
import { optionalNumberArg, type Read } from "./table-args";

const SECOND_AT = 1;
const OPTION_AT = 2;
const DEFAULT_RATIO = 1;
const ESTIMATE_HEADER = ["", "estimate", "lower", "upper"];

/** A series argument: one row or one column of numbers, else #VALUE!. */
function seriesAt(args: string[], context: FunctionContext, at: number): Read<number[]> {
  const table = matrixArg(args, context, at);
  if (isSpreadsheetErrorValue(table)) return table;
  return table.length === 1 || table.every((row) => row.length === 1) ? table.flat() : VALUE_ERROR;
}

/** The two series, of one length, then the option strictly between `low` and `high` (`fallback` when left out). */
function pairArgs(args: string[], context: FunctionContext, fallback: number, high: number): Read<[number[], number[], number]> {
  const first = seriesAt(args, context, 0);
  if (isSpreadsheetErrorValue(first)) return first;
  const second = seriesAt(args, context, SECOND_AT);
  if (isSpreadsheetErrorValue(second)) return second;
  if (second.length !== first.length) return VALUE_ERROR;
  const option = optionalNumberArg(args, context, OPTION_AT, fallback);
  if (isSpreadsheetErrorValue(option)) return option;
  return option > 0 && option < high ? [first, second, option] : NUM_ERROR;
}

const estimateRows = (names: readonly string[], estimates: readonly Estimate[]): CellValue[][] => [
  ESTIMATE_HEADER,
  ...estimates.map(({ estimate, lower, upper }, at) => [names[at] ?? "", ...[estimate, lower, upper].map(finiteOrNum)]),
];

// BLANDALTMAN(a, b, [ci])
const blandAltmanHandler: FunctionHandler = (args, context) => {
  const read = pairArgs(args, context, DEFAULT_CONFIDENCE, 1);
  if (isSpreadsheetErrorValue(read)) return read;
  const estimates = blandAltman(...read);
  return isSpreadsheetErrorValue(estimates) ? estimates : estimateRows(["bias", "lower_limit", "upper_limit"], estimates);
};

// DEMING(x, y, [ratio])
const demingHandler: FunctionHandler = (args, context) => {
  const read = pairArgs(args, context, DEFAULT_RATIO, Number.POSITIVE_INFINITY);
  if (isSpreadsheetErrorValue(read)) return read;
  const fit = deming(...read);
  if (isSpreadsheetErrorValue(fit)) return fit;
  return [["", "estimate", "se"], ...["intercept", "slope"].map((name, at) => [name, ...(fit[at] ?? []).map(finiteOrNum)])];
};

// PASSING.BABLOK(x, y, [ci])
const passingBablokHandler: FunctionHandler = (args, context) => {
  const read = pairArgs(args, context, DEFAULT_CONFIDENCE, 1);
  if (isSpreadsheetErrorValue(read)) return read;
  const estimates = passingBablok(...read);
  return isSpreadsheetErrorValue(estimates) ? estimates : estimateRows(["intercept", "slope"], estimates);
};

[
  {
    name: "BLANDALTMAN",
    handler: blandAltmanHandler,
    description:
      "Bland-Altman agreement of two methods measuring the same items, as R BlandAltmanLeh's bland.altman.stats: the bias (mean of a − b) and the limits of agreement bias ± 1.96 sd of the differences, each with its ci (default 0.95) t interval; spills a header and three rows (not an Excel function)",
    examples: ["BLANDALTMAN(B2:B51, C2:C51)", "BLANDALTMAN(B2:B51, C2:C51, 0.9)"],
  },
  {
    name: "DEMING",
    handler: demingHandler,
    description:
      "Deming regression of y on x with errors in both, ratio (default 1) the variance of y's errors over x's, as scipy's odr fits that line: the intercept and slope with their jackknife standard errors; spills a header and two rows (not an Excel function)",
    examples: ["DEMING(B2:B51, C2:C51)", "DEMING(B2:B51, C2:C51, 2)"],
  },
  {
    name: "PASSING.BABLOK",
    handler: passingBablokHandler,
    description:
      "Passing-Bablok regression of y on x as Passing and Bablok (1983) define it: the shifted median of the pairwise slopes and the median intercept, with ci (default 0.95) confidence intervals from the slopes' ranks (rounded half to even); spills a header and two rows (not an Excel function)",
    examples: ["PASSING.BABLOK(B2:B51, C2:C51)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, minArgs: 2, maxArgs: 3, category: "Statistical", spills: true }));
