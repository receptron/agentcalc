/**
 * MERGE.INTERVAL: not an Excel function; it joins each row of a table to every row of another whose
 * interval (a lo and a hi column) holds the row's value, as SQL's BETWEEN join, or pandas' cross merge
 * filtered by `lo <= x < hi`. The rules live in table-merge-interval-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { VALUE_ERROR, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { isLeftOut, type Read } from "./table-args";
import { sideArg, valuesArg } from "./table-merge-args";
import { isIntervalClosed, isIntervalHow, mergedInterval, type IntervalClosed, type IntervalHow } from "./table-merge-interval-math";

const [LEFT_AT, RIGHT_AT, VALUE_AT, LO_AT, HI_AT, HOW_AT, CLOSED_AT] = [0, 1, 2, 3, 4, 5, 6];

/** One column name at `index`: a header's text or a 1-based number; an array of several is #VALUE!. */
function columnArg(args: string[], context: FunctionContext, index: number): CellValue | null {
  const values = valuesArg(args, context, index);
  return values.length === 1 ? (values[0] ?? null) : null;
}

/** The name at `index`, in any case, that `isName` accepts; `fallback` when left out; else #VALUE!. */
function nameArg<Name extends string>(
  args: string[],
  context: FunctionContext,
  index: number,
  isName: (name: string) => name is Name,
  fallback: Name | null,
): Read<Name> {
  if (isLeftOut(args, index) && fallback !== null) return fallback;
  const value = context.evaluateFormula(requiredArg(context, args, index));
  if (isSpreadsheetErrorValue(value)) return value;
  const name = typeof value === "string" ? value.toLowerCase() : "";
  return isName(name) ? name : VALUE_ERROR;
}

// MERGE.INTERVAL(left, right, value_col, lo_col, hi_col, how, [closed])
const mergeIntervalHandler: FunctionHandler = (args, context) => {
  const [value, lo, hi] = [columnArg(args, context, VALUE_AT), columnArg(args, context, LO_AT), columnArg(args, context, HI_AT)];
  if (value === null || lo === null || hi === null) return VALUE_ERROR;
  const left = sideArg(args, context, LEFT_AT, [value]);
  const right = sideArg(args, context, RIGHT_AT, [lo, hi]);
  const how: Read<IntervalHow> = nameArg(args, context, HOW_AT, isIntervalHow, null);
  const closed: Read<IntervalClosed> = nameArg(args, context, CLOSED_AT, isIntervalClosed, "left");
  if (isSpreadsheetErrorValue(left)) return left;
  if (isSpreadsheetErrorValue(right)) return right;
  if (isSpreadsheetErrorValue(how)) return how;
  return isSpreadsheetErrorValue(closed) ? closed : mergedInterval(left, right, how, closed);
};

functionRegistry.register({
  name: "MERGE.INTERVAL",
  handler: mergeIntervalHandler,
  minArgs: 6,
  maxArgs: 7,
  description:
    'Joins each row of a table with a header row to every row of another whose interval holds its value (value_col of the left; lo_col and hi_col of the right, each a number or a header), one row per match, as SQL\'s BETWEEN join or pandas\' cross merge filtered by lo <= x < hi: how "inner" (matches only) or "left" (every left row, blank where none matches); closed "left" (default), "right", "both" or "neither"; a blank lo or hi is unbounded; a lo above its hi is #VALUE!; clashing names take _x and _y; spills (not an Excel function)',
  examples: [
    'MERGE.INTERVAL(Orders!A1:C500, Tiers!A1:C10, "Qty", "Min", "Max", "left")',
    'MERGE.INTERVAL(A1:B40, D1:F6, "time", "start", "end", "inner", "both")',
  ],
  category: "Lookup & Reference",
  spills: true,
});
