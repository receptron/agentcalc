/**
 * MERGE: not an Excel function; it joins two tables with header rows on a key column, as pandas'
 * `merge` does. The rules live in table-merge-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { VALUE_ERROR, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { cellGrid, isLeftOut, type Read } from "./table-args";
import { isJoinHow, merged, type JoinHow, type MergeSide } from "./table-merge-math";

const [LEFT_AT, RIGHT_AT, LEFT_KEY_AT, RIGHT_KEY_AT, HOW_AT] = [0, 1, 2, 3, 4];

/** A key: a 1-based column number within the header, or a header's text that one column has (pandas refuses a key label that is not unique). */
function keyColumn(key: CellValue, header: readonly CellValue[]): Read<number> {
  if (isSpreadsheetErrorValue(key)) return key;
  if (typeof key === "number") return Number.isInteger(key) && key >= 1 && key <= header.length ? key - 1 : VALUE_ERROR;
  const column = typeof key === "string" ? header.indexOf(key) : -1;
  return column >= 0 && header.lastIndexOf(key) === column ? column : VALUE_ERROR;
}

/** One side of the join: its header row, body and key column. */
function sideArg(args: string[], context: FunctionContext, tableAt: number, key: CellValue): Read<MergeSide> {
  const [header = [], ...body] = cellGrid(args, context, tableAt);
  const column = keyColumn(key, header);
  return isSpreadsheetErrorValue(column) ? column : { header, body, key: column };
}

/** MERGE's how: "inner" (the default), "left", "right" or "outer", in any case; anything else #VALUE!. */
function howArg(args: string[], context: FunctionContext): Read<JoinHow> {
  if (isLeftOut(args, HOW_AT)) return "inner";
  const value = context.evaluateFormula(requiredArg(context, args, HOW_AT));
  if (isSpreadsheetErrorValue(value)) return value;
  const name = typeof value === "string" ? value.toLowerCase() : "";
  return isJoinHow(name) ? name : VALUE_ERROR;
}

// MERGE(left, right, left_key, [right_key], [how])
const mergeHandler: FunctionHandler = (args, context) => {
  const leftKey = context.evaluateFormula(requiredArg(context, args, LEFT_KEY_AT));
  const rightKey = isLeftOut(args, RIGHT_KEY_AT) ? leftKey : context.evaluateFormula(requiredArg(context, args, RIGHT_KEY_AT));
  const left = sideArg(args, context, LEFT_AT, leftKey);
  const right = sideArg(args, context, RIGHT_AT, rightKey);
  const how = howArg(args, context);
  if (isSpreadsheetErrorValue(left)) return left;
  if (isSpreadsheetErrorValue(right)) return right;
  return isSpreadsheetErrorValue(how) ? how : merged(left, right, how);
};

functionRegistry.register({
  name: "MERGE",
  handler: mergeHandler,
  minArgs: 3,
  maxArgs: 5,
  description:
    'Joins two tables with header rows on a key column (a number or a header; right_key defaults to left_key), as pandas\' merge: how "inner" (default), "left", "right" or "outer"; spills (not an Excel function)',
  examples: ['MERGE(A1:C50, F1:H20, "id")', 'MERGE(Orders!A1:D500, Customers!A1:C80, "customer", "id", "left")'],
  category: "Lookup & Reference",
  spills: true,
});
