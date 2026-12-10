/**
 * HAS(array, value), HASANY(array, values), HASALL(array, values), Excel 365's searches of an array
 * (https://support.microsoft.com/excel/functions/has-function, .../hasany-function, .../hasall-function).
 * The array and the values are read as XMATCH reads its lookup array, HAS's value as its lookup value;
 * HAS is evaluated element by element over an array value (registry.ts). The rules live in has-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { blankKeepingLookupValue, lookupCells } from "./lookupReading";
import type { LookupCell } from "./lookup-math";
import { isOneValueArgument, valueOrError } from "./table-args";
import { hasValue, hasValues } from "./has-math";

/** An argument's cells: a range's or an array's, blanks kept as null, or one value. */
function cellsOf(args: string[], context: FunctionContext, index: number): readonly LookupCell[] {
  const arg = requiredArg(context, args, index);
  return isOneValueArgument(arg) ? [valueOrError(arg, context)] : lookupCells(context, arg);
}

const hasHandler: FunctionHandler = (args, context) => hasValue(cellsOf(args, context, 0), blankKeepingLookupValue(context, requiredArg(context, args, 1)));

const valuesHandler =
  (every: boolean): FunctionHandler =>
  (args, context) =>
    hasValues(cellsOf(args, context, 0), cellsOf(args, context, 1), every);

const SEARCHES = [
  {
    name: "HAS",
    handler: hasHandler,
    description: "Returns TRUE where a value is found in an array or range",
    examples: ["HAS(A2:E2, 30)", 'HAS(A2:A7, {"a";"z"})'],
  },
  {
    name: "HASANY",
    handler: valuesHandler(false),
    description: "Returns TRUE if any of the values is found in an array or range",
    examples: ["HASANY(A2:E2, {20,99})"],
  },
  {
    name: "HASALL",
    handler: valuesHandler(true),
    description: "Returns TRUE if every one of the values is found in an array or range",
    examples: ["HASALL(A2:E2, {2,4})"],
  },
];

SEARCHES.forEach((search) => functionRegistry.register({ ...search, minArgs: 2, maxArgs: 2, category: "Lookup & Reference" }));
