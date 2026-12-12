/**
 * BREUSCHPAGAN.TEST, WHITE.TEST, RESET.TEST, GOLDFELDQUANDT.TEST and LJUNGBOX.TEST: not Excel or Google
 * Sheets functions; statsmodels' `het_breuschpagan`, `het_white`, `linear_reset`, `het_goldfeldquandt`
 * and `acorr_ljungbox`. known_y and known_x are read as OLS and LINEST read them, a series as PACF reads
 * it. The rules live in regression-diagnostics-math.ts, specification-tests-math.ts and ljung-box-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { regressionData, type RegressionData } from "./linest-math";
import { gridArg } from "./linest";
import { defaultLjungBoxLags, ljungBox } from "./ljung-box-math";
import { optionalGrid } from "./ols";
import { asRegressionFailure } from "./regressionFailure";
import { breuschPagan, whiteTest } from "./regression-diagnostics-math";
import { goldfeldQuandt, GOLDFELD_QUANDT_ALTERNATIVES, resetTest, type GoldfeldQuandtOptions } from "./specification-tests-math";
import { booleanArg, isLeftOut, optionalNumberArg, type Read } from "./table-args";
import { numberArg } from "./distribution-args";
import { wordArg } from "./wordArg";
import { seriesArg } from "./time-series";

const dataOf = (args: string[], context: FunctionContext): Read<RegressionData> =>
  regressionData(gridArg(requiredArg(context, args, 0), context), optionalGrid(args, context, 1));

const DEFAULT_RESET_POWER = 3;

// BREUSCHPAGAN.TEST(known_y, [known_x], [robust])
const breuschPaganHandler: FunctionHandler = (args, context) => {
  const data = dataOf(args, context);
  if (isSpreadsheetErrorValue(data)) return data;
  const robust = asRegressionFailure(booleanArg(args, context, 2, true));
  return isSpreadsheetErrorValue(robust) ? robust : breuschPagan(data, robust);
};

// WHITE.TEST(known_y, [known_x])
const whiteHandler: FunctionHandler = (args, context) => {
  const data = dataOf(args, context);
  return isSpreadsheetErrorValue(data) ? data : whiteTest(data);
};

// RESET.TEST(known_y, [known_x], [power], [use_f])
const resetHandler: FunctionHandler = (args, context) => {
  const data = dataOf(args, context);
  if (isSpreadsheetErrorValue(data)) return data;
  const power = optionalNumberArg(args, context, 2, DEFAULT_RESET_POWER);
  if (isSpreadsheetErrorValue(power)) return power;
  const useF = booleanArg(args, context, 3);
  return isSpreadsheetErrorValue(useF) ? useF : resetTest(data, { power, useF });
};

/** A number at `at`, or null when it is left out. */
const optionalAt = (args: string[], context: FunctionContext, at: number): Read<number | null> => (isLeftOut(args, at) ? null : numberArg(args, context, at));

/** GOLDFELDQUANDT.TEST's options, in argument order; a sort column outside x's columns is #NUM!. */
function goldfeldQuandtOptions(args: string[], context: FunctionContext, width: number): Read<GoldfeldQuandtOptions> {
  const sortColumn = optionalAt(args, context, 2);
  if (isSpreadsheetErrorValue(sortColumn)) return sortColumn;
  const split = optionalAt(args, context, 3);
  if (isSpreadsheetErrorValue(split)) return split;
  const drop = optionalAt(args, context, 4);
  if (isSpreadsheetErrorValue(drop)) return drop;
  const alternative = wordArg(args, context, 5, GOLDFELD_QUANDT_ALTERNATIVES, "increasing");
  if (isSpreadsheetErrorValue(alternative)) return alternative;
  const column = sortColumn === null ? null : sortColumn - 1;
  if (column !== null && !(Number.isInteger(column) && column >= 0 && column < width)) return NUM_ERROR;
  return { sortColumn: column, split, drop, alternative };
}

// GOLDFELDQUANDT.TEST(known_y, [known_x], [sort_column], [split], [drop], [alternative])
const goldfeldQuandtHandler: FunctionHandler = (args, context) => {
  const data = dataOf(args, context);
  if (isSpreadsheetErrorValue(data)) return data;
  const options = goldfeldQuandtOptions(args, context, data.columns.length);
  return isSpreadsheetErrorValue(options) ? options : goldfeldQuandt(data, options);
};

// LJUNGBOX.TEST(values, [lags], [model_df])
const ljungBoxHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const lags = optionalNumberArg(args, context, 1, defaultLjungBoxLags(series.values.length));
  if (isSpreadsheetErrorValue(lags)) return lags;
  const modelDf = optionalNumberArg(args, context, 2, 0);
  return isSpreadsheetErrorValue(modelDf) ? modelDf : ljungBox(series.values, lags, modelDf);
};

[
  {
    name: "BREUSCHPAGAN.TEST",
    handler: breuschPaganHandler,
    minArgs: 1,
    maxArgs: 3,
    description:
      "Returns the Breusch-Pagan test that a least-squares fit's residual variance does not depend on x: LM, its p, F and its p, Koenker's robust form unless robust is FALSE, as statsmodels' het_breuschpagan; spills (not an Excel function)",
    examples: ["BREUSCHPAGAN.TEST(B2:B100, C2:E100)", "BREUSCHPAGAN.TEST(B2:B100, C2:E100, FALSE)"],
  },
  {
    name: "LJUNGBOX.TEST",
    handler: ljungBoxHandler,
    minArgs: 1,
    maxArgs: 3,
    description:
      "Returns the Ljung-Box test of a series' autocorrelation: Q and its p for each lag from 1 to lags (n / 5, at most 10, when left out), the χ² degrees of freedom less model_df, as statsmodels' acorr_ljungbox; spills (not an Excel function)",
    examples: ["LJUNGBOX.TEST(B2:B100, 10)", "LJUNGBOX.TEST(D2:D100, 12, 2)"],
  },
  {
    name: "WHITE.TEST",
    handler: whiteHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      "Returns White's test that a least-squares fit's residual variance does not depend on x, the squared residuals regressed on every product of the constant and the x columns: LM, its p, F and its p, as statsmodels' het_white; spills (not an Excel function)",
    examples: ["WHITE.TEST(B2:B200, C2:E200)"],
  },
  {
    name: "RESET.TEST",
    handler: resetHandler,
    minArgs: 1,
    maxArgs: 4,
    description:
      "Returns Ramsey's RESET test that the powers 2 to power (3 by default) of a least-squares fit's fitted values add nothing to it: the Wald χ² (F with use_f TRUE), its p and degrees of freedom, as statsmodels' linear_reset; spills (not an Excel function)",
    examples: ["RESET.TEST(B2:B200, C2:E200)", "RESET.TEST(B2:B200, C2:E200, 4, TRUE)"],
  },
  {
    name: "GOLDFELDQUANDT.TEST",
    handler: goldfeldQuandtHandler,
    minArgs: 1,
    maxArgs: 6,
    description:
      'Returns the Goldfeld-Quandt test that a least-squares fit\'s residual variance is the same before and after a split (half the rows by default; a share below 1 or a count of rows, drop rows left out after it), the rows sorted by the x column sort_column when given: F and its p, "increasing" (the default), "decreasing" or "two-sided", as statsmodels\' het_goldfeldquandt; spills (not an Excel function)',
    examples: ["GOLDFELDQUANDT.TEST(B2:B200, C2:E200)", 'GOLDFELDQUANDT.TEST(B2:B200, C2:E200, 1, 0.5, 0.2, "two-sided")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
