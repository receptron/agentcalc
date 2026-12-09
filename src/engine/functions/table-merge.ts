/**
 * MERGE: not an Excel function; it joins two tables with header rows on one or more key columns, as
 * pandas' `merge` does. The rules live in table-merge-math.ts.
 */

import { answersTable, functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { VALUE_ERROR, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { isSoleRangeReference } from "../spillCandidate";
import type { CellValue } from "../types";
import { allRead, cellGrid, isLeftOut, type Read } from "./table-args";
import { isJoinHow, merged, PANDAS_SUFFIXES, type JoinHow, type MergeSide, type Suffixes } from "./table-merge-math";

const [LEFT_AT, RIGHT_AT, LEFT_KEY_AT, RIGHT_KEY_AT, HOW_AT, SUFFIXES_AT] = [0, 1, 2, 3, 4, 5];

/** A key: a 1-based column number within the header, or a header's text that one column has (pandas refuses a key label that is not unique). */
function keyColumn(key: CellValue, header: readonly CellValue[]): Read<number> {
  if (isSpreadsheetErrorValue(key)) return key;
  if (typeof key === "number") return Number.isInteger(key) && key >= 1 && key <= header.length ? key - 1 : VALUE_ERROR;
  const column = typeof key === "string" ? header.indexOf(key) : -1;
  return column >= 0 && header.lastIndexOf(key) === column ? column : VALUE_ERROR;
}

/** The argument's values: one value, or each cell of an array or range in reading order, blank cells blank. */
function valuesArg(args: string[], context: FunctionContext, index: number): CellValue[] {
  const arg = requiredArg(context, args, index);
  return answersTable(arg) || isSoleRangeReference(arg) ? cellGrid(args, context, index).flat() : [context.evaluateFormula(arg)];
}

/** One side of the join: its header row, body and key columns. */
function sideArg(args: string[], context: FunctionContext, tableAt: number, keys: CellValue[]): Read<MergeSide> {
  const [header = [], ...body] = cellGrid(args, context, tableAt);
  const columns = allRead(keys.map((key) => keyColumn(key, header)));
  return isSpreadsheetErrorValue(columns) ? columns : { header, body, keys: columns };
}

/** MERGE's how: "inner" (the default), "left", "right" or "outer", in any case; anything else #VALUE!. */
function howArg(args: string[], context: FunctionContext): Read<JoinHow> {
  if (isLeftOut(args, HOW_AT)) return "inner";
  const value = context.evaluateFormula(requiredArg(context, args, HOW_AT));
  if (isSpreadsheetErrorValue(value)) return value;
  const name = typeof value === "string" ? value.toLowerCase() : "";
  return isJoinHow(name) ? name : VALUE_ERROR;
}

/** A suffix: text as written, a number as its text, blank for none (pandas' None); a logical #VALUE!. */
function suffixOf(value: CellValue): Read<string> {
  if (isSpreadsheetErrorValue(value)) return value;
  if (typeof value === "string" || typeof value === "number") return String(value);
  return VALUE_ERROR;
}

/** MERGE's suffixes: two values, `_x` and `_y` when left out, as pandas'. */
function suffixesArg(args: string[], context: FunctionContext): Read<Suffixes> {
  if (isLeftOut(args, SUFFIXES_AT)) return PANDAS_SUFFIXES;
  const suffixes = allRead(valuesArg(args, context, SUFFIXES_AT).map(suffixOf));
  if (isSpreadsheetErrorValue(suffixes)) return suffixes;
  const [left, right] = suffixes;
  return suffixes.length === PANDAS_SUFFIXES.length && left !== undefined && right !== undefined ? [left, right] : VALUE_ERROR;
}

// MERGE(left, right, left_key, [right_key], [how], [suffixes])
const mergeHandler: FunctionHandler = (args, context) => {
  const leftKeys = valuesArg(args, context, LEFT_KEY_AT);
  const rightKeys = isLeftOut(args, RIGHT_KEY_AT) ? leftKeys : valuesArg(args, context, RIGHT_KEY_AT);
  const left = sideArg(args, context, LEFT_AT, leftKeys);
  const right = sideArg(args, context, RIGHT_AT, rightKeys);
  const how = howArg(args, context);
  const suffixes = suffixesArg(args, context);
  if (isSpreadsheetErrorValue(left)) return left;
  if (isSpreadsheetErrorValue(right)) return right;
  if (isSpreadsheetErrorValue(how)) return how;
  return isSpreadsheetErrorValue(suffixes) ? suffixes : merged(left, right, how, suffixes);
};

functionRegistry.register({
  name: "MERGE",
  handler: mergeHandler,
  minArgs: 3,
  maxArgs: 6,
  description:
    'Joins two tables with header rows on key columns (a number or a header, or an array of them for several keys; right_key defaults to left_key), as pandas\' merge: how "inner" (default), "left", "right" or "outer"; suffixes for clashing names, {"_x","_y"} by default; spills (not an Excel function)',
  examples: [
    'MERGE(A1:C50, F1:H20, "id")',
    'MERGE(Orders!A1:D500, Customers!A1:C80, "customer", "id", "left")',
    'MERGE(A1:D50, F1:I20, {"grp","x"}, , "outer", {"_l","_r"})',
  ],
  category: "Lookup & Reference",
  spills: true,
});
