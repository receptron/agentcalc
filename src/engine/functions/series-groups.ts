/**
 * The `by` argument of the series functions (CUMSUM, DIFF, PCTCHANGE, SHIFT, RANKS, ROLLING, EXPANDING, EWM,
 * FILLNA, INTERPOLATE, ZSCORE and RESAMPLE), and CUMCOUNT: not Excel functions; they compute what pandas'
 * `groupby(keys).cumsum()` and its kin do. The rules live in series-groups-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { SparseGrid } from "../sparseCells";
import type { CellValue } from "../types";
import { blockHeight, isSparse, type CellBlock } from "./cellBlock";
import { oversizedCells } from "./pairSides";
import { storedKeyGroups, storedKeysByRow } from "./storedKeyGroups";
import { cumulativeCount, groupedPoints, keysPerPoint, withinGroups, type SeriesRule } from "./series-groups-math";
import { booleanArg, isLeftOut } from "./table-args";
import { alongSeries } from "./time-series";

/** The cells an argument holds, a reference's blank cells read as empty text. */
function gridArg(args: string[], context: FunctionContext, index: number): CellValue[][] {
  const arg = requiredArg(context, args, index);
  return context.getRangeGrid ? context.getRangeGrid(arg) : [[context.evaluateFormula(arg)]];
}

/** The keys at `index` as `gridArg` reads them, except a reference too large to lay out, kept as its stored cells. */
const keysBlock = (args: string[], context: FunctionContext, index: number): CellBlock =>
  oversizedCells(requiredArg(context, args, index), context) ?? gridArg(args, context, index);

/** Each point's key cells from the `by` argument at `index`, for a series of `count` points; null when it is left
 *  out. Keys too large to lay out are each as wide as the reference, so they answer #NUM! once their shape fits. */
export function groupKeysArg(args: string[], context: FunctionContext, index: number, count: number, isRow: boolean): CellValue[][] | null | SpreadsheetError {
  if (isLeftOut(args, index)) return null;
  const block = keysBlock(args, context, index);
  if (!isSparse(block)) return keysPerPoint(block, count, isRow);
  const byRow = storedKeysByRow(block, count, isRow);
  if (isSpreadsheetErrorValue(byRow)) return byRow;
  const groups = storedKeyGroups(block, byRow);
  return isSpreadsheetErrorValue(groups) ? groups : NUM_ERROR;
}

/** The groups the `by` argument at `index` makes of a series of `count` points, or null when it is left out. */
export function groupsArg(args: string[], context: FunctionContext, index: number, count: number, isRow: boolean): number[][] | null | SpreadsheetError {
  if (isLeftOut(args, index)) return null;
  const block = keysBlock(args, context, index);
  if (!isSparse(block)) return keyGroups(keysPerPoint(block, count, isRow));
  const byRow = storedKeysByRow(block, count, isRow);
  return isSpreadsheetErrorValue(byRow) ? byRow : storedKeyGroups(block, byRow);
}

const keyGroups = (keys: CellValue[][] | SpreadsheetError): number[][] | SpreadsheetError => (isSpreadsheetErrorValue(keys) ? keys : groupedPoints(keys));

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
  const block = keysBlock(args, context, 0);
  const keyed = isSparse(block) ? storedCumcountKeys(block) : cumcountKeys(block);
  if (isSpreadsheetErrorValue(keyed.groups)) return keyed.groups;
  const ascending = booleanArg(args, context, 1, true);
  if (isSpreadsheetErrorValue(ascending)) return ascending;
  return alongSeries({ values: [], isRow: keyed.isRow }, cumulativeCount(keyed.count, keyed.groups, ascending));
};

interface CumcountKeys {
  groups: number[][] | SpreadsheetError;
  count: number;
  isRow: boolean;
}

/** CUMCOUNT's keys: a single row's cells each a key, else each row a key. */
function cumcountKeys(grid: CellValue[][]): CumcountKeys {
  const isRow = grid.length === 1;
  const keys = isRow ? (grid[0] ?? []).map((cell) => [cell]) : grid;
  return { groups: groupedPoints(keys), count: keys.length, isRow };
}

/** Keys too large to lay out are many rows, each row a key. */
const storedCumcountKeys = (block: SparseGrid): CumcountKeys => ({ groups: storedKeyGroups(block, true), count: blockHeight(block), isRow: false });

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
