/**
 * PACF, CCF, ADFULLER, KPSS.TEST and GRANGER.TEST: not Excel or Google Sheets functions; statsmodels'
 * `pacf`, `ccf`, `adfuller`, `kpss` and `grangercausalitytests`. A series is read as AUTOCORREL reads it (one row or one column of numbers in order; a
 * blank or text that is not a number is #VALUE!), and an answer by lag keeps the series' direction.
 * The rules live in time-series-diagnostics-math.ts, adf-math.ts, mackinnon-math.ts, kpss-math.ts and
 * granger-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { ADF_AUTOLAGS, ADF_REGRESSIONS, augmentedDickeyFuller } from "./adf-math";
import { grangerCausality } from "./granger-math";
import { KPSS_LAG_RULES, KPSS_REGRESSIONS, kpssTest, type KpssLags } from "./kpss-math";
import { wordArg } from "./wordArg";
import { booleanArg, isLeftOut, numberArg, type Read } from "./table-args";
import { alongSeries, seriesArg, type Series } from "./time-series";
import { crossCorrelation, defaultPacfLags, PACF_METHOD_NAMES, partialAutocorrelation } from "./time-series-diagnostics-math";

const PACF_WORDS = Object.keys(PACF_METHOD_NAMES);

/** A count of lags at `at`, or `fallback` when it is left out. */
const lagsArg = (args: string[], context: FunctionContext, at: number, fallback: number): Read<number> =>
  isLeftOut(args, at) ? fallback : numberArg(args, context, at);

// PACF(values, [nlags], [method])
const pacfHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const lags = lagsArg(args, context, 1, defaultPacfLags(series.values.length));
  if (isSpreadsheetErrorValue(lags)) return lags;
  const word = wordArg(args, context, 2, PACF_WORDS, "ywadjusted");
  if (isSpreadsheetErrorValue(word)) return word;
  const answers = partialAutocorrelation(series.values, lags, PACF_METHOD_NAMES[word] ?? "ywadjusted");
  return isSpreadsheetErrorValue(answers) ? answers : alongSeries(series, answers);
};

/** CCF's two series, the second read only once the first has no error. */
function seriesPair(args: string[], context: FunctionContext): [Series, Series] | SpreadsheetError {
  const x = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(x)) return x;
  const y = seriesArg(args, context, 1);
  return isSpreadsheetErrorValue(y) ? y : [x, y];
}

// CCF(x, y, [nlags], [adjusted])
const ccfHandler: FunctionHandler = (args, context) => {
  const pair = seriesPair(args, context);
  if (isSpreadsheetErrorValue(pair)) return pair;
  const [x, y] = pair;
  const count = lagsArg(args, context, 2, x.values.length);
  if (isSpreadsheetErrorValue(count)) return count;
  const adjusted = booleanArg(args, context, 3, true);
  if (isSpreadsheetErrorValue(adjusted)) return adjusted;
  const answers = crossCorrelation(x.values, y.values, count, adjusted);
  return isSpreadsheetErrorValue(answers) ? answers : alongSeries(x, answers);
};

// ADFULLER(values, [maxlag], [regression], [autolag])
const adfHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const most = isLeftOut(args, 1) ? null : numberArg(args, context, 1);
  if (isSpreadsheetErrorValue(most)) return most;
  const regression = wordArg(args, context, 2, ADF_REGRESSIONS, "c");
  if (isSpreadsheetErrorValue(regression)) return regression;
  const autolag = wordArg(args, context, 3, ADF_AUTOLAGS, "aic");
  return isSpreadsheetErrorValue(autolag) ? autolag : augmentedDickeyFuller(series.values, most, regression, autolag);
};

// GRANGER.TEST(y, x, maxlag)
const grangerHandler: FunctionHandler = (args, context) => {
  const y = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(y)) return y;
  const x = seriesArg(args, context, 1);
  if (isSpreadsheetErrorValue(x)) return x;
  const most = numberArg(args, context, 2);
  return isSpreadsheetErrorValue(most) ? most : grangerCausality(y.values, x.values, most);
};

/** KPSS.TEST's nlags: "auto" (also when left out), "legacy" or a number; other text or a logical is #VALUE!. */
function kpssLagsArg(args: string[], context: FunctionContext, at: number): Read<KpssLags> {
  if (isLeftOut(args, at)) return "auto";
  const value = context.evaluateFormula(requiredArg(context, args, at));
  if (isSpreadsheetErrorValue(value) || typeof value === "number") return value;
  return (typeof value === "string" ? KPSS_LAG_RULES.find((word) => word === value.toLowerCase()) : undefined) ?? VALUE_ERROR;
}

// KPSS.TEST(series, [regression], [nlags])
const kpssHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const regression = wordArg(args, context, 1, KPSS_REGRESSIONS, "c");
  if (isSpreadsheetErrorValue(regression)) return regression;
  const lags = kpssLagsArg(args, context, 2);
  return isSpreadsheetErrorValue(lags) ? lags : kpssTest(series.values, regression, lags);
};

const DIAGNOSTIC_FUNCTIONS = [
  {
    name: "PACF",
    handler: pacfHandler,
    minArgs: 1,
    maxArgs: 3,
    description:
      'Returns a series\' partial autocorrelation at each lag from 0 to nlags, by "ywadjusted" (the default), "ywmle" or "ols", as statsmodels\' pacf; spills (not an Excel function)',
    examples: ["PACF(B2:B100)", 'PACF(B2:B100, 12, "ols")'],
  },
  {
    name: "CCF",
    handler: ccfHandler,
    minArgs: 2,
    maxArgs: 4,
    description:
      "Returns the cross-correlation of x at t + k with y at t for each lag k from 0, nlags of them (every lag when left out), as statsmodels' ccf; spills (not an Excel function)",
    examples: ["CCF(B2:B100, C2:C100)", "CCF(B2:B100, C2:C100, 13)"],
  },
  {
    name: "ADFULLER",
    handler: adfHandler,
    minArgs: 1,
    maxArgs: 4,
    description:
      'Returns the augmented Dickey-Fuller unit-root test of a series: statistic, p-value, lags used, observations and the 1%, 5% and 10% critical values, with regression "c", "ct", "ctt" or "n" and autolag "aic", "bic", "t-stat" or "none", as statsmodels\' adfuller; spills (not an Excel function)',
    examples: ["ADFULLER(B2:B100)", 'ADFULLER(B2:B100, 4, "ct", "none")'],
  },
  {
    name: "KPSS.TEST",
    handler: kpssHandler,
    minArgs: 1,
    maxArgs: 3,
    description:
      'Returns the KPSS test of a series, stationarity the null (the opposite of ADFULLER\'s): statistic, p-value (interpolated in the table and clipped to 0.01..0.1, its label then saying the actual p is smaller or greater), lags used and the 10%, 5%, 2.5% and 1% critical values, with regression "c" or "ct" and nlags "auto", "legacy" or a whole number below the count; a series left with no residual is #DIV/0!; as statsmodels\' kpss; spills (not an Excel function)',
    examples: ["KPSS.TEST(B2:B100)", 'KPSS.TEST(B2:B100, "ct", "legacy")'],
  },
  {
    name: "GRANGER.TEST",
    handler: grangerHandler,
    minArgs: 3,
    maxArgs: 3,
    description:
      "Returns whether past x helps predict y beyond y's own past, a row per lag from 1 to maxlag under a header: the F test (F, P-value, df den, df num) and the chi-square test (statistic, P-value), as statsmodels' grangercausalitytests ssr_ftest and ssr_chi2test with the columns [y, x]; y and x of different lengths are #N/A, maxlag must be a whole number from 1 with more than 3·maxlag + 1 points (#NUM!), a lagged column that never varies or a perfect fit is #DIV/0!, and lagged columns that cannot be told apart #NUM!; spills (not an Excel function)",
    examples: ["GRANGER.TEST(C2:C100, B2:B100, 4)"],
  },
];

DIAGNOSTIC_FUNCTIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
