/**
 * MEDIAN.WEIGHTED, PERCENTILE.WEIGHTED and STDEV.WEIGHTED, AVERAGE.WEIGHTED's partners, which Excel
 * and Google Sheets do not have. Values and weights are read as AVERAGE.WEIGHTED reads one pair;
 * the rules live in weighted-statistics-math.ts.
 */

import { functionRegistry, numberArgumentAt, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { Weighted } from "./sheets-statistics-math";
import { pairsAt, throwOnMissingSheet } from "./sheets-statistics";
import { isLeftOut } from "./table-args";
import { weightedMedian, weightedPercentile, weightedStdev } from "./weighted-statistics-math";

const PAIR_ARGS = 2;
const K_INDEX = 2;
const DDOF_INDEX = 2;
// statsmodels DescrStatsW's default: the weights as shares, Σw the divisor.
const DEFAULT_DDOF = 0;

/** A rule over the pairs and one number argument after them, read once the pairs are. */
const withNumber =
  (index: number, rule: (pairs: Weighted[], number: number) => number | SpreadsheetError, fallback?: number): FunctionHandler =>
  (args, context: FunctionContext) => {
    throwOnMissingSheet(args, context);
    const pairs = pairsAt(args, context, 0);
    if (isSpreadsheetErrorValue(pairs)) return pairs;
    const number = fallback !== undefined && isLeftOut(args, index) ? fallback : numberArgumentAt(context, args, index);
    return isSpreadsheetErrorValue(number) ? number : rule(pairs, number);
  };

const medianHandler: FunctionHandler = (args, context) => {
  const pairs = pairsAt(args, context, 0);
  return isSpreadsheetErrorValue(pairs) ? pairs : weightedMedian(pairs);
};

functionRegistry.register({
  name: "MEDIAN.WEIGHTED",
  handler: medianHandler,
  minArgs: PAIR_ARGS,
  maxArgs: PAIR_ARGS,
  description: "Returns the median of values weighted by the weights beside them, as statsmodels' DescrStatsW",
  examples: ["MEDIAN.WEIGHTED(B2:B20, C2:C20)"],
  category: "Statistical",
});

functionRegistry.register({
  name: "PERCENTILE.WEIGHTED",
  handler: withNumber(K_INDEX, weightedPercentile),
  minArgs: PAIR_ARGS + 1,
  maxArgs: PAIR_ARGS + 1,
  description: "Returns the k-th percentile (k from 0 to 1) of values weighted by the weights beside them, as statsmodels' DescrStatsW",
  examples: ["PERCENTILE.WEIGHTED(B2:B20, C2:C20, 0.9)"],
  category: "Statistical",
});

functionRegistry.register({
  name: "STDEV.WEIGHTED",
  handler: withNumber(DDOF_INDEX, weightedStdev, DEFAULT_DDOF),
  minArgs: PAIR_ARGS,
  maxArgs: PAIR_ARGS + 1,
  description: "Returns the standard deviation of values weighted by the weights beside them, dividing by their total less ddof (0 by default)",
  examples: ["STDEV.WEIGHTED(B2:B20, C2:C20)", "STDEV.WEIGHTED(B2:B20, C2:C20, 1)"],
  category: "Statistical",
});
