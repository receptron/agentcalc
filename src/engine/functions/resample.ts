/**
 * RESAMPLE(dates, values, rule, function, [by]): not an Excel function; pandas'
 * `df.resample(rule, on=dates).agg(function)`. One row per period from the first date's to the last
 * date's, empty periods kept: the period's label, then the function over each value column's cells in it.
 * With by, pandas' `groupby(by).resample(rule)`: each group's rows, its key cells before the label.
 * The function is a name or a LAMBDA of one parameter, as GROUPBY and ROLLING take. The rules live in
 * resample-math.ts.
 */

import { BLANK_ELEMENT } from "../blankElement";
import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { aggregatorFor } from "./let-lambda";
import { resamplePeriods, type Periods } from "./resample-math";
import { groupKeysArg, pointsAt } from "./series-groups";
import { groupedPoints } from "./series-groups-math";
import { finiteCell } from "./series-transforms-math";
import { cellGrid, valueOrError } from "./table-args";
import { seriesArg } from "./time-series";

const RULE_ARG = 2;
const FUNCTION_ARG = 3;
const BY_ARG = 4;

type Aggregate = (column: CellValue[][]) => CellValue;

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

/** A row per period: its label, then the function over each value column's cells in it; `rowOf` takes a
 *  period's member (a position among the dates the periods were made of) to its row of values. */
function resampledRows(values: CellArray, periods: Periods, aggregate: Aggregate, rowOf: (member: number) => number): CellValue[][] {
  const columns = (values[0] ?? []).map((_, column) => column);
  return periods.labels.map((label, period) => {
    const rows = (periods.members[period] ?? []).map(rowOf);
    const line: CellValue[] = [label];
    return line.concat(columns.map((column) => finiteCell(aggregate(periodColumn(values, rows, column)))));
  });
}

/** Each group's rows (in the order its key first appears), its key cells before each: the periods from the
 *  group's first date to its last. The first error any group's periods answer is the answer. */
function groupedRows(
  args: string[],
  context: FunctionContext,
  dates: readonly number[],
  values: CellArray,
  keys: CellValue[][],
  aggregate: Aggregate,
): CellArray | SpreadsheetError {
  const groups = groupedPoints(keys);
  if (isSpreadsheetErrorValue(groups)) return groups;
  const blocks = groups.map((group) => {
    const periods = periodsArg(args, context, pointsAt(dates, group));
    const key = keys[group[0] ?? 0] ?? [];
    return isSpreadsheetErrorValue(periods) ? periods : resampledRows(values, periods, aggregate, (member) => group[member] ?? 0).map((row) => key.concat(row));
  });
  const failed = blocks.find(isSpreadsheetErrorValue);
  return failed ?? blocks.flatMap((block) => (isSpreadsheetErrorValue(block) ? [] : block));
}

/** RESAMPLE by group: the function read, then each group's own periods (the whole series' span is never
 *  checked, as pandas bins each group alone). */
function groupedResample(
  args: string[],
  context: FunctionContext,
  dates: readonly number[],
  values: CellArray,
  keys: CellValue[][],
): CellArray | SpreadsheetError {
  const aggregate = aggregatorFor(requiredArg(context, args, FUNCTION_ARG), context);
  return isSpreadsheetErrorValue(aggregate) ? aggregate : groupedRows(args, context, dates, values, keys, aggregate);
}

const resampleHandler: FunctionHandler = (args, context) => {
  const dates = datesArg(args, context);
  if (isSpreadsheetErrorValue(dates)) return dates;
  const values = valuesArg(args, context, dates.length);
  if (isSpreadsheetErrorValue(values)) return values;
  const keys = groupKeysArg(args, context, BY_ARG, dates.length, false);
  if (keys !== null) return isSpreadsheetErrorValue(keys) ? keys : groupedResample(args, context, dates, values, keys);
  const periods = periodsArg(args, context, dates);
  if (isSpreadsheetErrorValue(periods)) return periods;
  const aggregate = aggregatorFor(requiredArg(context, args, FUNCTION_ARG), context);
  return isSpreadsheetErrorValue(aggregate) ? aggregate : resampledRows(values, periods, aggregate, (member) => member);
};

functionRegistry.register({
  name: "RESAMPLE",
  handler: resampleHandler,
  minArgs: 4,
  maxArgs: 5,
  category: "Statistical",
  spills: true,
  description:
    'Values binned on a regular grid of periods by their dates, as pandas\' resample(rule).agg(function): a row per period from the first date\'s to the last\'s, empty periods kept, the period\'s label (a date) then the function (SUM, AVERAGE, COUNT… or a LAMBDA of one parameter) over each value column; rule "D", "7D", "6h", "W" (weeks ending Sunday), "W-MON", "MS"/"ME" (months by first/last day), "QS"/"QE", "YS"/"YE", "QS-FEB", "YE-MAR", "2MS"; an empty period gives the function a blank cell (SUM 0); with by (group keys, one per date), each group\'s periods from its first date to its last, its key cells before the label, as pandas\' groupby(by).resample(rule); spills (not an Excel function)',
  examples: [
    'RESAMPLE(A2:A100, B2:B100, "MS", SUM)',
    'RESAMPLE(A2:A100, B2:C100, "W-MON", AVERAGE)',
    'RESAMPLE(A2:A100, B2:B100, "QS", COUNT)',
    'RESAMPLE(B2:B5000, C2:C5000, "MS", SUM, A2:A5000)',
  ],
});
