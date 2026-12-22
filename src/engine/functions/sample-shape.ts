/**
 * ECDF, LMOMENTS, BARNARD.TEST and BOSCHLOO.TEST: not Excel or Google Sheets functions; scipy.stats' ecdf (with
 * statsmodels' DKW band), lmoment, barnard_exact and boschloo_exact. Samples are read as the other tests read them
 * (numbers only, text and blanks skipped), tables as FISHER.TEST reads its table. The rules live in ecdf-math.ts,
 * lmoments-math.ts and exact-unconditional-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { countTable, isTwoByTwo } from "./countTables";
import { ecdf } from "./ecdf-math";
import { barnardExact, boschlooExact } from "./exact-unconditional-math";
import { readRanges } from "./hypothesis-tests";
import { lMoments } from "./lmoments-math";
import { rangeNumbers } from "./statistical";
import { booleanArg, isLeftOut, numbersArg, optionalNumberArg, type Read } from "./table-args";
import { DETAIL_SPILLS, detailSpillsAt, testOptions } from "./testArgs";
import { testAnswer, type TestOutcome } from "./testResult";

const X_AT = 1;
const CONFIDENCE_AT = 2;
const DEFAULT_CONFIDENCE = 0.95;
const ORDERS_AT = 1;
const STANDARDIZE_AT = 2;
const DEFAULT_ORDERS = 4;
/** Higher orders cancel to rounding noise in double precision. */
export const MAX_ORDERS = 20;
const DETAIL_AT = 2;
const POOLED_AT = 3;

/** The numbers of the first argument; none is #DIV/0!. */
function sampleArg(args: string[], context: FunctionContext): Read<number[]> {
  const ranges = readRanges(args, context, 1);
  if (!Array.isArray(ranges)) return ranges;
  const values = rangeNumbers(ranges[0] ?? []);
  return values.length > 0 ? values : DIV_ZERO_ERROR;
}

/** A number strictly between 0 and 1 at `at`, `fallback` when left out. */
function fractionArg(args: string[], context: FunctionContext, at: number, fallback: number): Read<number> {
  const value = optionalNumberArg(args, context, at, fallback);
  return isSpreadsheetErrorValue(value) || (value > 0 && value < 1) ? value : NUM_ERROR;
}

// ECDF(values, [x], [confidence])
const ecdfHandler: FunctionHandler = (args, context) => {
  const values = sampleArg(args, context);
  if (isSpreadsheetErrorValue(values)) return values;
  const at = isLeftOut(args, X_AT) ? undefined : numbersArg(args, context, X_AT);
  if (isSpreadsheetErrorValue(at)) return at;
  const confidence = fractionArg(args, context, CONFIDENCE_AT, DEFAULT_CONFIDENCE);
  if (isSpreadsheetErrorValue(confidence)) return confidence;
  const rows: CellArray = ecdf(values, at, confidence).map((point) => [point.x, point.cdf, point.lower, point.upper]);
  return [["x", "cdf", "lower", "upper"], ...rows];
};

/** LMOMENTS' order count, a whole number from 1 to MAX_ORDERS (4 when left out). */
function ordersArg(args: string[], context: FunctionContext): Read<number> {
  const orders = optionalNumberArg(args, context, ORDERS_AT, DEFAULT_ORDERS);
  return isSpreadsheetErrorValue(orders) || (Number.isInteger(orders) && orders >= 1 && orders <= MAX_ORDERS) ? orders : NUM_ERROR;
}

/** An L-moment that is not finite (an order past the sample's size, or a ratio over λ₂ of 0) is #DIV/0!. */
const momentCell = (moment: number): CellValue => (Number.isFinite(moment) ? moment : DIV_ZERO_ERROR);

// LMOMENTS(values, [n], [standardize])
const lmomentsHandler: FunctionHandler = (args, context) => {
  const values = sampleArg(args, context);
  if (isSpreadsheetErrorValue(values)) return values;
  const orders = ordersArg(args, context);
  if (isSpreadsheetErrorValue(orders)) return orders;
  const standardize = booleanArg(args, context, STANDARDIZE_AT, true);
  if (isSpreadsheetErrorValue(standardize)) return standardize;
  const label = (k: number): string => (standardize && k >= 2 ? `t${k + 1}` : `l${k + 1}`);
  const rows: CellArray = lMoments(values, orders, standardize).map((moment, k) => [label(k), momentCell(moment)]);
  return rows;
};

/** The four counts of a 2×2 table, row by row. */
function tableCounts(args: string[], context: FunctionContext): Read<number[]> {
  const table = countTable(args, context, 0, { whole: true, fits: isTwoByTwo });
  return isSpreadsheetErrorValue(table) ? table : table.flat();
}

/** A result past the table limit is #NUM!. */
const limited = (outcome: TestOutcome | null): TestOutcome | SpreadsheetError => outcome ?? NUM_ERROR;

// BARNARD.TEST(table, [alternative], [detail], [pooled])
const barnardHandler: FunctionHandler = (args, context) => {
  const counts = tableCounts(args, context);
  if (isSpreadsheetErrorValue(counts)) return counts;
  const options = testOptions(args, context, 1);
  if (isSpreadsheetErrorValue(options)) return options;
  const pooled = booleanArg(args, context, POOLED_AT, true);
  return isSpreadsheetErrorValue(pooled) ? pooled : testAnswer(limited(barnardExact(counts, options.alternative, pooled)), options.detail);
};

// BOSCHLOO.TEST(table, [alternative], [detail])
const boschlooHandler: FunctionHandler = (args, context) => {
  const counts = tableCounts(args, context);
  if (isSpreadsheetErrorValue(counts)) return counts;
  const options = testOptions(args, context, 1);
  return isSpreadsheetErrorValue(options) ? options : testAnswer(limited(boschlooExact(counts, options.alternative)), options.detail);
};

[
  {
    name: "ECDF",
    handler: ecdfHandler,
    minArgs: 1,
    maxArgs: 3,
    spills: true,
    description:
      "The empirical distribution function of a sample, as scipy.stats.ecdf, with the Dvoretzky-Kiefer-Wolfowitz band at confidence (0.95 by default): spills a header x, cdf, lower, upper and a row per distinct value, or per x given (not an Excel function)",
    examples: ["ECDF(B2:B100)", "ECDF(B2:B100, {10,20,30}, 0.9)"],
  },
  {
    name: "LMOMENTS",
    handler: lmomentsHandler,
    minArgs: 1,
    maxArgs: 3,
    spills: true,
    description:
      "The sample L-moments of orders 1 to n (4 by default), as scipy.stats.lmoment: l1 and l2, then the L-moment ratios t3, t4, … (the L-moments themselves when standardize is FALSE), each beside its name (not an Excel function)",
    examples: ["LMOMENTS(B2:B100)", "LMOMENTS(B2:B100, 6, FALSE)"],
  },
  {
    name: "BARNARD.TEST",
    ...detailSpillsAt(DETAIL_AT),
    handler: barnardHandler,
    minArgs: 1,
    maxArgs: 4,
    description:
      'Returns the p value of Barnard\'s exact unconditional test of a 2x2 table whose columns are two binomial samples, "two-sided" (the default), "less" or "greater"; detail TRUE spills the Wald statistic and the p value; pooled FALSE uses the unpooled variance, as scipy.stats.barnard_exact (not an Excel function)',
    examples: ["BARNARD.TEST(B2:C3)", 'BARNARD.TEST(B2:C3, "less", TRUE, FALSE)'],
  },
  {
    name: "BOSCHLOO.TEST",
    ...DETAIL_SPILLS,
    handler: boschlooHandler,
    minArgs: 1,
    maxArgs: 3,
    description:
      'Returns the p value of Boschloo\'s exact unconditional test of a 2x2 table whose columns are two binomial samples, "two-sided" (the default), "less" or "greater"; detail TRUE spills the statistic (Fisher\'s one-sided p value) and the p value, as scipy.stats.boschloo_exact (not an Excel function)',
    examples: ["BOSCHLOO.TEST(B2:C3)", 'BOSCHLOO.TEST(B2:C3, "greater", TRUE)'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
