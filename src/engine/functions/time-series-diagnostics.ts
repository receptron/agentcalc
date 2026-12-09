/**
 * PACF, CCF and ADFULLER: not Excel or Google Sheets functions; statsmodels' `pacf`, `ccf` and
 * `adfuller`. A series is read as AUTOCORREL reads it (one row or one column of numbers in order; a
 * blank or text that is not a number is #VALUE!), and an answer by lag keeps the series' direction.
 * The rules live in time-series-diagnostics-math.ts, adf-math.ts and mackinnon-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { ADF_AUTOLAGS, ADF_REGRESSIONS, augmentedDickeyFuller } from "./adf-math";
import { wordArg } from "./group-tests";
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
];

DIAGNOSTIC_FUNCTIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
