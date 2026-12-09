/**
 * MERGE: not an Excel function; it joins two tables with header rows on one or more key columns, as
 * pandas' `merge` does. The rules live in table-merge-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { VALUE_ERROR, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { isLeftOut, type Read } from "./table-args";
import { sideArg, suffixesArg, valuesArg } from "./table-merge-args";
import { isJoinHow, merged, type JoinHow } from "./table-merge-math";

const [LEFT_AT, RIGHT_AT, LEFT_KEY_AT, RIGHT_KEY_AT, HOW_AT, SUFFIXES_AT] = [0, 1, 2, 3, 4, 5];

/** MERGE's how: "inner" (the default), "left", "right" or "outer", in any case; anything else #VALUE!. */
function howArg(args: string[], context: FunctionContext): Read<JoinHow> {
  if (isLeftOut(args, HOW_AT)) return "inner";
  const value = context.evaluateFormula(requiredArg(context, args, HOW_AT));
  if (isSpreadsheetErrorValue(value)) return value;
  const name = typeof value === "string" ? value.toLowerCase() : "";
  return isJoinHow(name) ? name : VALUE_ERROR;
}

// MERGE(left, right, left_key, [right_key], [how], [suffixes])
const mergeHandler: FunctionHandler = (args, context) => {
  const leftKeys = valuesArg(args, context, LEFT_KEY_AT);
  const rightKeys = isLeftOut(args, RIGHT_KEY_AT) ? leftKeys : valuesArg(args, context, RIGHT_KEY_AT);
  const left = sideArg(args, context, LEFT_AT, leftKeys);
  const right = sideArg(args, context, RIGHT_AT, rightKeys);
  const how = howArg(args, context);
  const suffixes = suffixesArg(args, context, SUFFIXES_AT);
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
