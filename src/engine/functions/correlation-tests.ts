/**
 * CORREL.TEST(array1, array2, [method]): not an Excel function; the two-sided p value of the
 * correlation of two ranges, as scipy.stats answers it. The rules live in correlation-tests-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { VALUE_ERROR, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { CORRELATION_METHODS, correlationProbability, type CorrelationMethod } from "./correlation-tests-math";
import { pairsFrom } from "./statistical-analysis";
import { isLeftOut, type Read } from "./table-args";

/** A correlation method at `at`: "pearson" (the default, also when written empty), "spearman" or
 *  "kendall", in any case; anything else #VALUE!. */
export function correlationMethodArg(args: string[], context: FunctionContext, at: number): Read<CorrelationMethod> {
  if (isLeftOut(args, at)) return "pearson";
  const value = context.evaluateFormula(requiredArg(context, args, at));
  if (isSpreadsheetErrorValue(value)) return value;
  const method = typeof value === "string" ? CORRELATION_METHODS.find((name) => name === value.toLowerCase()) : undefined;
  return method ?? VALUE_ERROR;
}

const correlationTestHandler: FunctionHandler = (args, context) => {
  const pairs = pairsFrom(args, context);
  if (!("ys" in pairs)) return pairs;
  const method = correlationMethodArg(args, context, 2);
  return isSpreadsheetErrorValue(method) ? method : correlationProbability(pairs, method);
};

functionRegistry.register({
  name: "CORREL.TEST",
  handler: correlationTestHandler,
  minArgs: 2,
  maxArgs: 3,
  category: "Statistical",
  description:
    'Returns the two-sided p value of the correlation of two ranges under no association, "pearson" (the default), "spearman" or "kendall", as scipy.stats (not an Excel function)',
  examples: ["CORREL.TEST(A2:A20, B2:B20)", 'CORREL.TEST(A2:A20, B2:B20, "kendall")'],
});
