/**
 * RESAMPLE(dates, values, rule, function): not an Excel function; pandas'
 * `df.resample(rule, on=dates).agg(function)`. One row per period from the first date's to the last
 * date's, empty periods kept: the period's label, then the function over each value column's cells in it.
 * The function is a name or a LAMBDA of one parameter, as GROUPBY and ROLLING take. The rules live in
 * resample-math.ts.
 */

import { BLANK_ELEMENT } from "../blankElement";
import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { aggregatorFor } from "./let-lambda";
import { resamplePeriods, type Periods } from "./resample-math";
import { finiteCell } from "./series-transforms-math";
import { cellGrid, valueOrError } from "./table-args";
import { seriesArg } from "./time-series";

const RULE_ARG = 2;
const FUNCTION_ARG = 3;

/** The dates: one column, or one cell. */
function datesArg(args: string[], context: FunctionContext): number[] | SpreadsheetError {
  const dates = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(dates)) return dates;
  return dates.isRow && dates.values.length > 1 ? VALUE_ERROR : dates.values;
}

/** The values: a row per date, one or more columns, a blank cell kept blank so COUNT and AVERAGE pass it by. */
function valuesArg(args: string[], context: FunctionContext, rowCount: number): CellArray | SpreadsheetError {
  const values = cellGrid(args, context, 1);
  return values.length === rowCount ? values : VALUE_ERROR;
}

/** The periods the dates fall in, by the rule's text. */
function periodsArg(args: string[], context: FunctionContext, dates: readonly number[]): Periods | SpreadsheetError {
  const rule = valueOrError(requiredArg(context, args, RULE_ARG), context);
  if (isSpreadsheetErrorValue(rule)) return rule;
  return typeof rule === "string" ? resamplePeriods(dates, rule) : VALUE_ERROR;
}

/** A value column's cells in a period as a column; an empty period is one blank cell, so SUM answers 0. */
const periodColumn = (values: CellArray, rows: readonly number[], column: number): CellValue[][] =>
  rows.length > 0 ? rows.map((row) => [values[row]?.[column] ?? BLANK_ELEMENT]) : [[BLANK_ELEMENT]];

const resampleHandler: FunctionHandler = (args, context) => {
  const dates = datesArg(args, context);
  if (isSpreadsheetErrorValue(dates)) return dates;
  const values = valuesArg(args, context, dates.length);
  if (isSpreadsheetErrorValue(values)) return values;
  const periods = periodsArg(args, context, dates);
  if (isSpreadsheetErrorValue(periods)) return periods;
  const aggregate = aggregatorFor(requiredArg(context, args, FUNCTION_ARG), context);
  if (isSpreadsheetErrorValue(aggregate)) return aggregate;
  const columns = (values[0] ?? []).map((_, column) => column);
  return periods.labels.map((label, period) => {
    const line: CellValue[] = [label];
    return line.concat(columns.map((column) => finiteCell(aggregate(periodColumn(values, periods.members[period] ?? [], column)))));
  });
};

functionRegistry.register({
  name: "RESAMPLE",
  handler: resampleHandler,
  minArgs: 4,
  maxArgs: 4,
  category: "Statistical",
  spills: true,
  description:
    'Values binned on a regular grid of periods by their dates, as pandas\' resample(rule).agg(function): a row per period from the first date\'s to the last\'s, empty periods kept, the period\'s label (a date) then the function (SUM, AVERAGE, COUNT… or a LAMBDA of one parameter) over each value column; rule "D", "7D", "6h", "W" (weeks ending Sunday), "W-MON", "MS"/"ME" (months by first/last day), "QS"/"QE", "YS"/"YE", "QS-FEB", "YE-MAR", "2MS"; an empty period gives the function a blank cell (SUM 0); spills (not an Excel function)',
  examples: ['RESAMPLE(A2:A100, B2:B100, "MS", SUM)', 'RESAMPLE(A2:A100, B2:C100, "W-MON", AVERAGE)', 'RESAMPLE(A2:A100, B2:B100, "QS", COUNT)'],
});
