/**
 * MANNKENDALL.TEST and JONCKHEERE.TEST: not Excel or Google Sheets functions; pymannkendall's trend tests and
 * statsmodels' `jonckheere_terpstra`. The rules live in mann-kendall-math.ts and jonckheere-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray } from "../types";
import { cellIdentity } from "./array-functions-math";
import { pointsArg } from "./arima";
import { sortedLabels } from "./classification-metrics-math";
import { JT_ALTERNATIVES, jonckheereTerpstra } from "./jonckheere-math";
import { mannKendall, MK_VARIANTS, type MkResult, type MkVariant } from "./mann-kendall-math";
import { labelsOf, metricPairs, numbersOf } from "./metric-pairs-math";
import { cellGrid, isLeftOut, optionalNumberArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

const VARIANT_AT = 1;
const ALPHA_AT = 2;
const PERIOD_AT = 3;
const DEFAULT_ALPHA = 0.05;
const DEFAULT_PERIOD = 12;
const ALTERNATIVE_AT = 2;
const MIN_GROUPS = 2;
/** Every pair of points is compared (Sen's slope sorts every pairwise slope): past this many, too much for a cell. */
export const MAX_TREND_POINTS = 2000;

/** alpha, strictly between 0 and 1 (0.05 when left out). */
function alphaArg(args: string[], context: FunctionContext): Read<number> {
  const alpha = optionalNumberArg(args, context, ALPHA_AT, DEFAULT_ALPHA);
  return isSpreadsheetErrorValue(alpha) || (alpha > 0 && alpha < 1) ? alpha : NUM_ERROR;
}

/** The seasonal test's period, a whole number from 1 (12 when left out); given to another variant it is #VALUE!. */
function periodArg(args: string[], context: FunctionContext, variant: MkVariant): Read<number> {
  if (variant !== "seasonal") return isLeftOut(args, PERIOD_AT) ? 1 : VALUE_ERROR;
  const period = optionalNumberArg(args, context, PERIOD_AT, DEFAULT_PERIOD);
  return isSpreadsheetErrorValue(period) || (Number.isInteger(period) && period >= 1) ? period : NUM_ERROR;
}

/** The result as label and value rows, pymannkendall's names; a statistic that is not finite (too few points,
 *  no spread) is #DIV/0!. */
function mkTable(result: MkResult): CellArray | SpreadsheetError {
  const numbers = [result.p, result.z, result.tau, result.s, result.varS, result.slope, result.intercept];
  if (!numbers.every(Number.isFinite)) return DIV_ZERO_ERROR;
  return [
    ["trend", result.trend],
    ["h", result.h],
    ["p", result.p],
    ["z", result.z],
    ["Tau", result.tau],
    ["s", result.s],
    ["var_s", result.varS],
    ["slope", result.slope],
    ["intercept", result.intercept],
  ];
}

// MANNKENDALL.TEST(values, [variant], [alpha], [period])
const mannKendallHandler: FunctionHandler = (args, context) => {
  const points = pointsArg(args, context);
  if (isSpreadsheetErrorValue(points)) return points;
  if (points.values.length > MAX_TREND_POINTS) return NUM_ERROR;
  const variant = wordArg(args, context, VARIANT_AT, MK_VARIANTS, "original");
  if (isSpreadsheetErrorValue(variant)) return variant;
  const alpha = alphaArg(args, context);
  if (isSpreadsheetErrorValue(alpha)) return alpha;
  const period = periodArg(args, context, variant);
  if (isSpreadsheetErrorValue(period)) return period;
  // No season holds two points, so nothing is compared; checked before a list per season is made.
  if (variant === "seasonal" && period >= points.values.length) return DIV_ZERO_ERROR;
  return mkTable(mannKendall(points.values, variant, alpha, period));
};

/** The values and each one's group as its place among the labels in SORT's order; fewer than two groups is #NUM!. */
function groupedValues(args: string[], context: FunctionContext): Read<{ values: number[]; groups: number[]; count: number }> {
  const pairs = metricPairs(cellGrid(args, context, 0).flat(), cellGrid(args, context, 1).flat());
  if (isSpreadsheetErrorValue(pairs)) return pairs;
  const values = numbersOf(pairs.actual);
  if (isSpreadsheetErrorValue(values)) return values;
  if (values.length > MAX_TREND_POINTS) return NUM_ERROR;
  const labels = labelsOf(pairs.predicted);
  if (isSpreadsheetErrorValue(labels)) return labels;
  const order = sortedLabels(labels);
  if (order.length < MIN_GROUPS) return NUM_ERROR;
  const at = new Map(order.map((label, index) => [cellIdentity(label), index]));
  return { values, groups: labels.map((label) => at.get(cellIdentity(label)) ?? 0), count: order.length };
}

// JONCKHEERE.TEST(values, groups, [alternative])
const jonckheereHandler: FunctionHandler = (args, context) => {
  const grouped = groupedValues(args, context);
  if (isSpreadsheetErrorValue(grouped)) return grouped;
  const alternative = wordArg(args, context, ALTERNATIVE_AT, JT_ALTERNATIVES, "larger");
  if (isSpreadsheetErrorValue(alternative)) return alternative;
  const result = jonckheereTerpstra(grouped.values, grouped.groups, grouped.count, alternative);
  if (isSpreadsheetErrorValue(result)) return result;
  const answer: CellArray = [
    ["statistic", result.statistic],
    ["pvalue", result.pvalue],
    ["zstat", result.zstat],
    ["mean_null", result.meanNull],
    ["var_null", result.varNull],
    ["tau", result.tau],
  ];
  return answer;
};

[
  {
    name: "MANNKENDALL.TEST",
    handler: mannKendallHandler,
    minArgs: 1,
    maxArgs: 4,
    description:
      'The Mann-Kendall trend test of a series, as pymannkendall: variant "original" (the default), "hamed_rao" or "yue_wang" (variance corrected for autocorrelation) or "seasonal" (Hirsch-Slack, with a period, 12 by default); spills trend, h (significant at alpha, 0.05 by default), p, z, Tau, s, var_s and Sen\'s slope and intercept beside their names; a blank point is skipped (not an Excel function)',
    examples: ["MANNKENDALL.TEST(B2:B100)", 'MANNKENDALL.TEST(B2:B121, "seasonal", 0.05, 12)'],
  },
  {
    name: "JONCKHEERE.TEST",
    handler: jonckheereHandler,
    minArgs: 2,
    maxArgs: 3,
    description:
      'The Jonckheere-Terpstra test that values rise (alternative "larger", the default), fall ("smaller") or move ("two-sided") across groups ordered as SORT orders their labels, as statsmodels\' jonckheere_terpstra; spills statistic, pvalue, zstat, mean_null, var_null and tau beside their names (not an Excel function)',
    examples: ["JONCKHEERE.TEST(B2:B40, A2:A40)", 'JONCKHEERE.TEST(B2:B40, A2:A40, "two-sided")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
