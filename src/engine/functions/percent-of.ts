/**
 * PERCENTOF(data_subset, data_all): each argument is read as SUM reads it, a logical value or numeric
 * text written directly counting and a range's text and blanks skipped; the first error, left to
 * right, is the answer (one read from a range or an array as #NUM!). The rules live in percent-of-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isRangeNumber } from "../numericCoercion";
import type { SpreadsheetError } from "../spreadsheet-errors";
import { collectNumbersOrError } from "./statistical";
import { writtenValueNumber } from "./statistical-math";
import { percentOf, percentOfError } from "./percent-of-math";

const numbersOf = (arg: string | undefined, context: FunctionContext): number[] | SpreadsheetError =>
  collectNumbersOrError([arg ?? ""], context, isRangeNumber, writtenValueNumber, percentOfError);

const percentOfHandler: FunctionHandler = (args, context) => {
  const subset = numbersOf(args[0], context);
  if (!Array.isArray(subset)) return subset;
  const all = numbersOf(args[1], context);
  return Array.isArray(all) ? percentOf(subset, all) : all;
};

functionRegistry.register({
  name: "PERCENTOF",
  handler: percentOfHandler,
  minArgs: 2,
  maxArgs: 2,
  description: "Returns the sum of a subset as a share of the sum of all the data",
  examples: ["PERCENTOF(B2:B4, B2:B10)", "GROUPBY(A2:A10, B2:B10, PERCENTOF)"],
  category: "Mathematical",
});
