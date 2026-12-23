/**
 * CUMSUM, CUMPROD, CUMMAX, CUMMIN, FILLNA and INTERPOLATE: not Excel functions; they compute what
 * pandas' `cumsum`, `cumprod`, `cummax`, `cummin`, `fillna` (`ffill`, `bfill`) and `interpolate` do, a
 * value per point along a row or a column. The rules live in series-fill-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { NA_ERROR, VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { isSoleReference } from "../spillCandidate";
import type { CellValue, FormulaValue } from "../types";
import {
  cumulativeMax,
  cumulativeMin,
  cumulativeProduct,
  cumulativeSum,
  filledFrom,
  filledWith,
  interpolated,
  isMissing,
  type FillMethod,
} from "./series-fill-math";
import { answersByGroup, groupsArg, pointsAt } from "./series-groups";
import { bySeriesGroups } from "./series-groups-math";
import { alongSeries, seriesArg, type Series } from "./time-series";
import { naFailureAsMissing } from "./naFailureAsMissing";
import { notALineReference } from "./lineReference";

const METHODS: readonly FillMethod[] = ["ffill", "bfill"];

/** A row or column of cells, a reference's blank cells read as empty text. */
export interface CellLine {
  cells: CellValue[];
  isRow: boolean;
}

const gridOf = (arg: string, context: FunctionContext): CellValue[][] => (context.getRangeGrid ? context.getRangeGrid(arg) : [[context.evaluateFormula(arg)]]);

function lineOf(grid: CellValue[][]): CellLine | SpreadsheetError {
  const isRow = grid.length === 1;
  return isRow || grid.every((row) => row.length === 1) ? { cells: grid.flat(), isRow } : VALUE_ERROR;
}

/** The series argument as a line of cells; a calculation failing with an error fails the function with it. */
export function cellLineArg(args: string[], context: FunctionContext, index: number): CellLine | SpreadsheetError {
  const arg = requiredArg(context, args, index);
  return notALineReference(arg, context) ?? lineOf(gridOf(arg, context));
}

/** `cellLineArg` for a function reading #N/A as a missing point: a calculation failing with #N/A is one #N/A cell, as
 *  a written `NA()` is, and the function's own rules decide from there. Any other failure still fails it. */
export function lineWithMissingArg(args: string[], context: FunctionContext, index: number): CellLine | SpreadsheetError {
  const arg = requiredArg(context, args, index);
  return notALineReference(arg, context) ?? lineOf(naFailureAsMissing(() => gridOf(arg, context)));
}

export const asSeries = (line: CellLine): Series => ({ values: [], isRow: line.isRow });

const cumulativeHandler =
  (rule: (values: readonly number[]) => CellValue[]): FunctionHandler =>
  (args, context) => {
    const series = seriesArg(args, context, 0);
    if (isSpreadsheetErrorValue(series)) return series;
    const groups = groupsArg(args, context, 1, series.values.length, series.isRow);
    if (isSpreadsheetErrorValue(groups)) return groups;
    const totals = bySeriesGroups(series.values, groups, rule);
    return isSpreadsheetErrorValue(totals) ? totals : alongSeries(series, totals);
  };

/** The fill argument as one value: a reference's blank cell is missing (#N/A, pandas' NaN), unlike a typed ""; a range of more than one cell is #VALUE!. */
function fillValue(arg: string, context: FunctionContext): CellValue {
  if (!isSoleReference(arg) || !context.getRangeGrid) return context.evaluateFormula(arg);
  const grid = context.getRangeGrid(arg);
  if (grid.length !== 1 || grid[0]?.length !== 1) return VALUE_ERROR;
  const cell = grid[0][0] ?? "";
  return cell === "" ? NA_ERROR : cell;
}

/** FILLNA's second argument: "ffill" or "bfill" in any case, else the value to fill with. */
function fillChoice(args: string[], context: FunctionContext): { method: FillMethod } | { value: CellValue } | SpreadsheetError {
  const value = fillValue(requiredArg(context, args, 1).trim(), context);
  if (isSpreadsheetErrorValue(value) && !isMissing(value)) return value;
  const method = typeof value === "string" ? METHODS.find((name) => name === value.toLowerCase()) : undefined;
  return method ? { method } : { value };
}

const FILLNA_BY_AT = 2;
const INTERPOLATE_BY_AT = 1;

/** `rule` over the line's cells, or with by at `byAt` over each group's, along the line. */
function lineByGroup(
  args: string[],
  context: FunctionContext,
  byAt: number,
  line: CellLine,
  rule: (cells: CellValue[]) => CellValue[] | SpreadsheetError,
): FormulaValue {
  const shape = { count: line.cells.length, isRow: line.isRow };
  const answers = answersByGroup(args, context, byAt, shape, (positions) => rule(pointsAt(line.cells, positions)));
  return isSpreadsheetErrorValue(answers) ? answers : alongSeries(asSeries(line), answers);
}

// FILLNA(values, value_or_method, [by])
const fillnaHandler: FunctionHandler = (args, context) => {
  const line = lineWithMissingArg(args, context, 0);
  if (isSpreadsheetErrorValue(line)) return line;
  const choice = fillChoice(args, context);
  if (isSpreadsheetErrorValue(choice)) return choice;
  return lineByGroup(args, context, FILLNA_BY_AT, line, (cells) => ("method" in choice ? filledFrom(cells, choice.method) : filledWith(cells, choice.value)));
};

// INTERPOLATE(values, [by])
const interpolateHandler: FunctionHandler = (args, context) => {
  const line = lineWithMissingArg(args, context, 0);
  return isSpreadsheetErrorValue(line) ? line : lineByGroup(args, context, INTERPOLATE_BY_AT, line, interpolated);
};

[
  {
    name: "CUMSUM",
    handler: cumulativeHandler(cumulativeSum),
    minArgs: 1,
    maxArgs: 2,
    description:
      "The running total along a series, as pandas' cumsum; with by (group keys, one per point), within each group, as pandas' groupby cumsum; spills (not an Excel function)",
    examples: ["CUMSUM(B2:B100)", "CUMSUM(C2:C100, A2:A100)"],
  },
  {
    name: "CUMPROD",
    handler: cumulativeHandler(cumulativeProduct),
    minArgs: 1,
    maxArgs: 1,
    description: "The running product along a series, as pandas' cumprod (growth factors to an index); spills (not an Excel function)",
    examples: ["CUMPROD(1 + C2:C100)"],
  },
  {
    name: "CUMMAX",
    handler: cumulativeHandler(cumulativeMax),
    minArgs: 1,
    maxArgs: 1,
    description: "The running maximum along a series (the peak so far), as pandas' cummax; spills (not an Excel function)",
    examples: ["CUMMAX(B2:B100)", "B2:B100 / CUMMAX(B2:B100) - 1"],
  },
  {
    name: "CUMMIN",
    handler: cumulativeHandler(cumulativeMin),
    minArgs: 1,
    maxArgs: 1,
    description: "The running minimum along a series (the low so far), as pandas' cummin; spills (not an Excel function)",
    examples: ["CUMMIN(B2:B100)"],
  },
  {
    name: "FILLNA",
    handler: fillnaHandler,
    minArgs: 2,
    maxArgs: 3,
    description:
      'Fills each missing point (a blank cell or #N/A) of a row or column with a value, or with "ffill" / "bfill" from the point before or after, as pandas\' fillna; with by (group keys, one per point), within its group (filling from its own points); spills (not an Excel function)',
    examples: ['FILLNA(B2:B100, "ffill")', "FILLNA(B2:B100, 0)", 'FILLNA(C2:C100, "ffill", A2:A100)'],
  },
  {
    name: "INTERPOLATE",
    handler: interpolateHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      "Fills each missing point (a blank cell or #N/A) of a row or column on the line between its known neighbours, as pandas' interpolate; #N/A before the first known point, the last value after the last; with by (group keys, one per point), within its group (between its own points); spills (not an Excel function)",
    examples: ["INTERPOLATE(B2:B100)", "INTERPOLATE(C2:C100, A2:A100)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
