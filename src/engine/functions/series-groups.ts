/**
 * The `by` argument of the series functions (CUMSUM, DIFF, PCTCHANGE, SHIFT, RANKS, ROLLING, EXPANDING, EWM,
 * FILLNA, INTERPOLATE, ZSCORE and RESAMPLE), and CUMCOUNT: not Excel functions; they compute what pandas'
 * `groupby(keys).cumsum()` and its kin do. The rules live in series-groups-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { cumulativeCount, groupedPoints, keysPerPoint, withinGroups, type SeriesRule } from "./series-groups-math";
import { booleanArg, isLeftOut } from "./table-args";
import { alongSeries } from "./time-series";

/** The cells an argument holds, a reference's blank cells read as empty text. */
function gridArg(args: string[], context: FunctionContext, index: number): CellValue[][] {
  const arg = requiredArg(context, args, index);
  return context.getRangeGrid ? context.getRangeGrid(arg) : [[context.evaluateFormula(arg)]];
}

/** Each point's key cells from the `by` argument at `index`, for a series of `count` points; null when it is left out. */
export function groupKeysArg(args: string[], context: FunctionContext, index: number, count: number, isRow: boolean): CellValue[][] | null | SpreadsheetError {
  return isLeftOut(args, index) ? null : keysPerPoint(gridArg(args, context, index), count, isRow);
}

/** The groups the `by` argument at `index` makes of a series of `count` points, or null when it is left out. */
export function groupsArg(args: string[], context: FunctionContext, index: number, count: number, isRow: boolean): number[][] | null | SpreadsheetError {
  const keys = groupKeysArg(args, context, index, count, isRow);
  return keys === null || isSpreadsheetErrorValue(keys) ? keys : groupedPoints(keys);
}

/** `rule` over the positions of a series of `count` points: all of them when the `by` argument at `index` is
 *  left out, else each group's, in order, each answer put back at its point; the first error a group answers
 *  is the answer. The one place the window, fill and z-score functions take `by`: their rule reads its points
 *  by position. Only the groups are checked, not the whole series, as pandas' groupby checks a duration
 *  window's dates within each group. */
export function answersByGroup(
  args: string[],
  context: FunctionContext,
  index: number,
  series: { count: number; isRow: boolean },
  rule: SeriesRule<number>,
): CellValue[] | SpreadsheetError {
  const groups = groupsArg(args, context, index, series.count, series.isRow);
  if (isSpreadsheetErrorValue(groups)) return groups;
  const positions = Array.from({ length: series.count }, (_, position) => position);
  return groups === null ? rule(positions) : withinGroups(positions, groups, rule);
}

/** The points of `values` at `positions`, in order. */
export const pointsAt = <T>(values: readonly T[], positions: readonly number[]): T[] => positions.flatMap((position) => values.slice(position, position + 1));

// CUMCOUNT(keys, [ascending]): the keys are the range's rows (its columns a compound key), or a single row's cells.
const cumcountHandler: FunctionHandler = (args, context) => {
  const grid = gridArg(args, context, 0);
  const isRow = grid.length === 1;
  const keys = isRow ? (grid[0] ?? []).map((cell) => [cell]) : grid;
  const groups = groupedPoints(keys);
  if (isSpreadsheetErrorValue(groups)) return groups;
  const ascending = booleanArg(args, context, 1, true);
  if (isSpreadsheetErrorValue(ascending)) return ascending;
  return alongSeries({ values: [], isRow }, cumulativeCount(keys.length, groups, ascending));
};

functionRegistry.register({
  name: "CUMCOUNT",
  handler: cumcountHandler,
  minArgs: 1,
  maxArgs: 2,
  category: "Statistical",
  spills: true,
  description:
    "Each point's position within its group from 0 (the points of the same key, in order), as pandas' groupby cumcount; counted from each group's end when ascending is FALSE; spills (not an Excel function)",
  examples: ["CUMCOUNT(A2:A100)", "CUMCOUNT(A2:B100) + 1", "CUMCOUNT(A2:A100, FALSE)"],
});
