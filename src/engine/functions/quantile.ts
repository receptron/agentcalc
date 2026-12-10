/**
 * QUANTILE: not an Excel function; numpy's `quantile(values, q, method=…)` over the numbers of a range or
 * array, read as PERCENTILE reads them. The rule lives in quantile-math.ts.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { QUANTILE_METHODS, quantile } from "./quantile-math";
import { rankedHandler } from "./statistical-analysis";
import { wordArg } from "./wordArg";

const METHOD_AT = 2;

// QUANTILE(data, q, [method]): the method is read after data and q, so their errors answer first.
const quantileHandler: FunctionHandler = (args, context) =>
  rankedHandler((values, q) => {
    const method = wordArg(args, context, METHOD_AT, QUANTILE_METHODS, "linear");
    return isSpreadsheetErrorValue(method) ? method : quantile(values, q, method);
  })(args, context);

functionRegistry.register({
  name: "QUANTILE",
  handler: quantileHandler,
  minArgs: 2,
  maxArgs: 3,
  category: "Statistical",
  description:
    'The q-th quantile (q from 0 to 1) of the numbers in data, as numpy\'s quantile: method "linear" (default, as PERCENTILE.INC), "lower", "higher", "midpoint", "nearest", "inverted_cdf", "averaged_inverted_cdf", "closest_observation", "interpolated_inverted_cdf", "hazen", "weibull", "median_unbiased" or "normal_unbiased"; an array of q answers each (not an Excel function)',
  examples: ["QUANTILE(B2:B100, 0.9)", 'QUANTILE(B2:B100, 0.25, "median_unbiased")', 'QUANTILE(B2:B100, {0.1;0.5;0.9}, "nearest")'],
});
