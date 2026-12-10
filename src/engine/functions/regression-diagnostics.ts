/**
 * BREUSCHPAGAN.TEST and LJUNGBOX.TEST: not Excel or Google Sheets functions; statsmodels'
 * `het_breuschpagan` and `acorr_ljungbox`. known_y and known_x are read as OLS and LINEST read them, a
 * series as PACF reads it. The rules live in regression-diagnostics-math.ts and ljung-box-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { regressionData } from "./linest-math";
import { gridArg } from "./linest";
import { defaultLjungBoxLags, ljungBox } from "./ljung-box-math";
import { optionalGrid } from "./ols";
import { asRegressionFailure } from "./regressionFailure";
import { breuschPagan } from "./regression-diagnostics-math";
import { booleanArg, optionalNumberArg } from "./table-args";
import { seriesArg } from "./time-series";

// BREUSCHPAGAN.TEST(known_y, [known_x], [robust])
const breuschPaganHandler: FunctionHandler = (args, context) => {
  const data = regressionData(gridArg(requiredArg(context, args, 0), context), optionalGrid(args, context, 1));
  if (isSpreadsheetErrorValue(data)) return data;
  const robust = asRegressionFailure(booleanArg(args, context, 2, true));
  return isSpreadsheetErrorValue(robust) ? robust : breuschPagan(data, robust);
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
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
