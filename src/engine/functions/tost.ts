/**
 * TOST(range1, range2, low, upp, [type], [detail]): not an Excel function; statsmodels' equivalence
 * test of two one-sided t-tests (ttost_ind, pooled or "unequal", and ttost_paired). The samples, type
 * and detail are read as T.TEST reads them; the rule lives in tost-math.ts.
 */

import { blankAwareRangeReader, functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { numericPairs } from "./analysis-math";
import { numberArg } from "./distribution-args";
import { rangeNumbers } from "./statistical";
import { booleanArg, optionalNumberArg, type Read } from "./table-args";
import { DETAIL_SPILLS } from "./testArgs";
import { pairedShift, tost, twoSampleShift, type ShiftedT, type Tost } from "./tost-math";

const [PAIRED, EQUAL_VARIANCE, UNEQUAL_VARIANCE] = [1, 2, 3];
const [LOW_AT, UPP_AT, TYPE_AT, DETAIL_AT] = [2, 3, 4, 5];

/** The shifted t of the two ranges for the type: paired over the rows where both hold a number. */
function shiftedT([first, second]: CellValue[][], type: number): Read<ShiftedT> {
  if (type !== PAIRED) return twoSampleShift(rangeNumbers(first ?? []), rangeNumbers(second ?? []), type === EQUAL_VARIANCE);
  const pairs = numericPairs(first ?? [], second ?? []);
  return "ys" in pairs ? pairedShift(pairs.ys.map((y, index) => y - (pairs.xs[index] ?? 0))) : pairs;
}

/** low, upp and type (2 unless given, truncated; outside 1 to 3 #NUM!), the first error the answer. */
function boundsAndType(args: string[], context: FunctionContext): Read<{ low: number; upp: number; type: number }> {
  const [low, upp, rawType] = [numberArg(args, context, LOW_AT), numberArg(args, context, UPP_AT), optionalNumberArg(args, context, TYPE_AT, EQUAL_VARIANCE)];
  if (isSpreadsheetErrorValue(low)) return low;
  if (isSpreadsheetErrorValue(upp)) return upp;
  if (isSpreadsheetErrorValue(rawType)) return rawType;
  const type = Math.trunc(rawType);
  return type < PAIRED || type > UNEQUAL_VARIANCE ? NUM_ERROR : { low, upp, type };
}

/** The p value, then each one-sided test's statistic and p value, and the degrees of freedom. */
const tostRows = ({ pvalue, lower, upper, df }: Tost): CellValue[][] => [
  ["pvalue", pvalue],
  ["statistic_low", lower.statistic],
  ["pvalue_low", lower.pvalue],
  ["statistic_upp", upper.statistic],
  ["pvalue_upp", upper.pvalue],
  ["df", df],
];

const tostHandler: FunctionHandler = (args, context) => {
  const readRaw = blankAwareRangeReader(context);
  const samples = [readRaw(requiredArg(context, args, 0)), readRaw(requiredArg(context, args, 1))];
  const rangeError = samples.flat().find(isSpreadsheetErrorValue);
  if (rangeError) return rangeError;
  const options = boundsAndType(args, context);
  if (isSpreadsheetErrorValue(options)) return options;
  const detail = booleanArg(args, context, DETAIL_AT);
  if (isSpreadsheetErrorValue(detail)) return detail;
  const tAgainst = shiftedT(samples, options.type);
  if (isSpreadsheetErrorValue(tAgainst)) return tAgainst;
  const result = tost(tAgainst, options);
  if (result === null) return DIV_ZERO_ERROR;
  return detail ? tostRows(result) : result.pvalue;
};

functionRegistry.register({
  name: "TOST",
  handler: tostHandler,
  minArgs: 4,
  maxArgs: 6,
  ...DETAIL_SPILLS,
  category: "Statistical",
  description:
    "The equivalence test (two one-sided t-tests) that the difference of the means of range1 and range2 lies between low and upp, as statsmodels' ttost_ind and ttost_paired: the larger of the two one-sided p values; type 1 paired, 2 pooled (the default) or 3 unequal variances, as T.TEST; detail TRUE spills pvalue, each one-sided statistic and p value, and df (not an Excel function)",
  examples: ["TOST(A2:A30, B2:B30, -0.5, 0.5)", "TOST(A2:A30, B2:B30, -1, 1, 1, TRUE)"],
});
