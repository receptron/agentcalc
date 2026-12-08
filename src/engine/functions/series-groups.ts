/**
 * The `by` argument of CUMSUM, DIFF, PCTCHANGE, SHIFT and RANKS, and CUMCOUNT: not Excel functions; they
 * compute what pandas' `groupby(keys).cumsum()` and its kin do. The rules live in series-groups-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { cumulativeCount, groupedPoints, keysPerPoint } from "./series-groups-math";
import { booleanArg, isLeftOut } from "./table-args";
import { alongSeries } from "./time-series";

/** The cells an argument holds, a reference's blank cells read as empty text. */
function gridArg(args: string[], context: FunctionContext, index: number): CellValue[][] {
  const arg = requiredArg(context, args, index);
  return context.getRangeGrid ? context.getRangeGrid(arg) : [[context.evaluateFormula(arg)]];
}

/** The groups the `by` argument at `index` makes of a series of `count` points, or null when it is left out. */
export function groupsArg(args: string[], context: FunctionContext, index: number, count: number, isRow: boolean): number[][] | null | SpreadsheetError {
  if (isLeftOut(args, index)) return null;
  const keys = keysPerPoint(gridArg(args, context, index), count, isRow);
  return isSpreadsheetErrorValue(keys) ? keys : groupedPoints(keys);
}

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
