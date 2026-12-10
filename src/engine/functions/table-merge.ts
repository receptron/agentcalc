/**
 * MERGE: not an Excel function; it joins two tables with header rows on one or more key columns, as
 * pandas' `merge` does, or pairs every row of one with every row of the other (how "cross"). The
 * rules live in table-merge-math.ts and table-merge-join.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { VALUE_ERROR, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { isLeftOut, type Read } from "./table-args";
import { indicatorArg, sideArg, suffixesArg, validateArg, valuesArg } from "./table-merge-args";
import { isMergeHow, mergedTable, type MergeHow, type MergeOptions } from "./table-merge-join";
import type { MergeSide } from "./table-merge-math";

const [LEFT_AT, RIGHT_AT, LEFT_KEY_AT, RIGHT_KEY_AT, HOW_AT, SUFFIXES_AT, INDICATOR_AT, VALIDATE_AT] = [0, 1, 2, 3, 4, 5, 6, 7];

/** MERGE's how: "inner" (the default), "left", "right", "outer" or "cross", in any case; anything else #VALUE!. */
function howArg(args: string[], context: FunctionContext): Read<MergeHow> {
  if (isLeftOut(args, HOW_AT)) return "inner";
  const value = context.evaluateFormula(requiredArg(context, args, HOW_AT));
  if (isSpreadsheetErrorValue(value)) return value;
  const name = typeof value === "string" ? value.toLowerCase() : "";
  return isMergeHow(name) ? name : VALUE_ERROR;
}

/** The left and right keys: none for a cross join that leaves both out; otherwise right_key is
 *  left_key when left out (a cross join given keys is refused once they are read, as pandas refuses it). */
function keysArgs(args: string[], context: FunctionContext, crossing: boolean): [CellValue[], CellValue[]] {
  if (crossing && isLeftOut(args, LEFT_KEY_AT) && isLeftOut(args, RIGHT_KEY_AT)) return [[], []];
  const leftKeys = valuesArg(args, context, LEFT_KEY_AT);
  return [leftKeys, isLeftOut(args, RIGHT_KEY_AT) ? leftKeys : valuesArg(args, context, RIGHT_KEY_AT)];
}

/** The two tables with their key columns, the first error among them. */
function sidesArg(args: string[], context: FunctionContext, how: Read<MergeHow>): Read<[MergeSide, MergeSide]> {
  const keys = keysArgs(args, context, how === "cross");
  const left = sideArg(args, context, LEFT_AT, keys[0]);
  const right = sideArg(args, context, RIGHT_AT, keys[1]);
  if (isSpreadsheetErrorValue(left)) return left;
  return isSpreadsheetErrorValue(right) ? right : [left, right];
}

/** The suffixes, indicator and validate after how, the first error among them. */
function optionsArg(args: string[], context: FunctionContext, how: MergeHow): Read<MergeOptions> {
  const suffixes = suffixesArg(args, context, SUFFIXES_AT);
  const indicator = indicatorArg(args, context, INDICATOR_AT);
  const validate = validateArg(args, context, VALIDATE_AT);
  if (isSpreadsheetErrorValue(suffixes)) return suffixes;
  if (isSpreadsheetErrorValue(indicator)) return indicator;
  return isSpreadsheetErrorValue(validate) ? validate : { how, suffixes, indicator, validate };
}

// MERGE(left, right, left_key, [right_key], [how], [suffixes], [indicator], [validate])
const mergeHandler: FunctionHandler = (args, context) => {
  const how = howArg(args, context);
  const sides = sidesArg(args, context, how);
  if (isSpreadsheetErrorValue(sides)) return sides;
  if (isSpreadsheetErrorValue(how)) return how;
  const options = optionsArg(args, context, how);
  return isSpreadsheetErrorValue(options) ? options : mergedTable(sides[0], sides[1], options);
};

functionRegistry.register({
  name: "MERGE",
  handler: mergeHandler,
  minArgs: 3,
  maxArgs: 8,
  description:
    'Joins two tables with header rows on key columns (a number or a header, or an array of them for several keys; right_key defaults to left_key), as pandas\' merge: how "inner" (default), "left", "right", "outer", or "cross" (every pair of rows; leave the keys out); suffixes for clashing names, {"_x","_y"} by default; indicator TRUE (or a name) adds a "_merge" column saying left_only, right_only or both; validate "one_to_one", "one_to_many", "many_to_one" (or "1:1", "1:m", "m:1") is #VALUE! when keys repeat where they must not; spills (not an Excel function)',
  examples: [
    'MERGE(A1:C50, F1:H20, "id")',
    'MERGE(Orders!A1:D500, Customers!A1:C80, "customer", "id", "left")',
    'MERGE(A1:D50, F1:I20, {"grp","x"}, , "outer", {"_l","_r"})',
    'MERGE(A1:B4, D1:E4, "id", , "outer", , TRUE)',
    'MERGE(Sizes!A1:A4, Colours!A1:A3, , , "cross")',
    'MERGE(Orders!A1:D500, Customers!A1:C80, "customer", "id", "left", , , "many_to_one")',
  ],
  category: "Lookup & Reference",
  spills: true,
});
