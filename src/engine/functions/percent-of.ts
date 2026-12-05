/**
 * PERCENTOF(data_subset, data_all): each argument is read as SUM reads it, a logical value or numeric
 * text written directly counting and a range's text and blanks skipped; the first error, left to
 * right, is the answer. The rule lives in percent-of-math.ts.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { collectNumbersOrError } from "./statistical";
import { percentOf } from "./percent-of-math";

const percentOfHandler: FunctionHandler = (args, context) => {
  const subset = collectNumbersOrError([args[0] ?? ""], context);
  if (!Array.isArray(subset)) return subset;
  const all = collectNumbersOrError([args[1] ?? ""], context);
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
