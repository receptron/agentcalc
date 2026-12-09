/**
 * MERGEASOF: not an Excel function; it joins each row of a table to the nearest row of another on an
 * ordered number column, within rows of equal by keys, as pandas' `merge_asof` does. The rules live in
 * table-merge-asof-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { VALUE_ERROR, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { isLeftOut, type Read } from "./table-args";
import { isAsofDirection, mergedAsof, type AsofDirection } from "./table-merge-asof-math";
import { sideArg, suffixesArg, valuesArg } from "./table-merge-args";

const [LEFT_AT, RIGHT_AT, ON_AT, BY_AT, DIRECTION_AT, SUFFIXES_AT] = [0, 1, 2, 3, 4, 5];

/** The keys of each side: the on key, then the by keys. */
function keysArg(args: string[], context: FunctionContext): CellValue[] | null {
  const on = valuesArg(args, context, ON_AT);
  const by = isLeftOut(args, BY_AT) ? [] : valuesArg(args, context, BY_AT);
  return on.length === 1 ? [...on, ...by] : null;
}

/** MERGEASOF's direction: "backward" (the default), "forward" or "nearest", in any case; anything else #VALUE!. */
function directionArg(args: string[], context: FunctionContext): Read<AsofDirection> {
  if (isLeftOut(args, DIRECTION_AT)) return "backward";
  const value = context.evaluateFormula(requiredArg(context, args, DIRECTION_AT));
  if (isSpreadsheetErrorValue(value)) return value;
  const name = typeof value === "string" ? value.toLowerCase() : "";
  return isAsofDirection(name) ? name : VALUE_ERROR;
}

// MERGEASOF(left, right, on, [by], [direction], [suffixes])
const mergeAsofHandler: FunctionHandler = (args, context) => {
  const keys = keysArg(args, context);
  if (keys === null) return VALUE_ERROR;
  const left = sideArg(args, context, LEFT_AT, keys);
  const right = sideArg(args, context, RIGHT_AT, keys);
  const direction = directionArg(args, context);
  const suffixes = suffixesArg(args, context, SUFFIXES_AT);
  if (isSpreadsheetErrorValue(left)) return left;
  if (isSpreadsheetErrorValue(right)) return right;
  if (isSpreadsheetErrorValue(direction)) return direction;
  return isSpreadsheetErrorValue(suffixes) ? suffixes : mergedAsof(left, right, direction, suffixes);
};

functionRegistry.register({
  name: "MERGEASOF",
  handler: mergeAsofHandler,
  minArgs: 3,
  maxArgs: 6,
  description:
    'Joins each row of a table with a header row to the nearest row of another on an ascending number column (on, a number or a header), within rows of equal by keys, as pandas\' merge_asof: direction "backward" (default, the last at or before), "forward" or "nearest"; suffixes for clashing names; spills (not an Excel function)',
  examples: ['MERGEASOF(A1:C50, F1:H20, "time")', 'MERGEASOF(Trades!A1:D500, Quotes!A1:D900, "time", "ticker", "nearest")'],
  category: "Lookup & Reference",
  spills: true,
});
