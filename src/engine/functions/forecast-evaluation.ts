/**
 * FORECAST.SCORE and DM.TEST: not Excel or Google Sheets functions; utilsforecast's `losses` over one series and
 * statsmodels' `diebold_mariano_test`. The rules live in forecast-score-math.ts and dm-test-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR } from "../spreadsheet-errors";
import type { CellArray } from "../types";
import { dieboldMariano, DM_LOSS_WORDS, type DmLoss } from "./dm-test-math";
import {
  FORECAST_METRICS,
  forecastScore,
  forecastColumns,
  isIntervalMetric,
  pointColumns,
  trainingPoints,
  type ForecastMetric,
  type ForecastSide,
  type ForecastOptions,
  type ForecastPoints,
} from "./forecast-score-math";
import { finiteCell } from "./series-transforms-math";
import { oversizedCells } from "./pairSides";
import type { SubjectColumn } from "./survival-subjects";
import { booleanArg, cellGrid, isLeftOut, optionalNumberArg, type Read } from "./table-args";
import { wordFrom } from "./wordArg";

const METRIC_AT = 2;
const TRAIN_AT = 3;
const SEASON_AT = 4;
const Q_AT = 5;
const DEFAULT_QUANTILE = 0.5;
const DEFAULT_LEVEL = 0.95;
const HORIZON_AT = 3;
const LOSS_AT = 4;
const HARVEY_AT = 5;

/** A whole number of at least 1 at `at`, 1 when left out; any other number is #NUM!. */
function countArg(args: string[], context: FunctionContext, at: number): Read<number> {
  const count = optionalNumberArg(args, context, at, 1);
  return isSpreadsheetErrorValue(count) || (Number.isInteger(count) && count >= 1) ? count : NUM_ERROR;
}

/** A table argument, or the stored cells of a reference too large to lay out. */
const sideAt = (args: string[], context: FunctionContext, at: number): ForecastSide =>
  oversizedCells(requiredArg(context, args, at), context) ?? cellGrid(args, context, at);

/** A series argument, or the stored cells of a reference too large to lay out. */
const columnAt = (args: string[], context: FunctionContext, at: number): SubjectColumn =>
  oversizedCells(requiredArg(context, args, at), context) ?? cellGrid(args, context, at).flat();

/** The holdout's points: actual against the point forecast, or against the interval's two bounds. */
const forecastPoints = (args: string[], context: FunctionContext, metric: ForecastMetric): Read<ForecastPoints> =>
  forecastColumns(sideAt(args, context, 0), sideAt(args, context, 1), isIntervalMetric(metric));

/** pinball's quantile, from 0 to 1 (0.5 when left out), or winkler's level, strictly between 0 and 1 (0.95). */
function quantileArg(args: string[], context: FunctionContext, metric: ForecastMetric): Read<number> {
  const level = metric === "winkler";
  const q = optionalNumberArg(args, context, Q_AT, level ? DEFAULT_LEVEL : DEFAULT_QUANTILE);
  if (isSpreadsheetErrorValue(q)) return q;
  return (level ? q > 0 && q < 1 : q >= 0 && q <= 1) ? q : NUM_ERROR;
}

/** The training series (#N/A left out for mase and rmsse, which scale by it), the season and the quantile. */
function forecastOptions(args: string[], context: FunctionContext, metric: ForecastMetric): Read<ForecastOptions> {
  const scaled = metric === "mase" || metric === "rmsse";
  if (scaled && isLeftOut(args, TRAIN_AT)) return NA_ERROR;
  const train = scaled ? trainingPoints(columnAt(args, context, TRAIN_AT)) : [];
  if (isSpreadsheetErrorValue(train)) return train;
  const season = countArg(args, context, SEASON_AT);
  if (isSpreadsheetErrorValue(season)) return season;
  const q = quantileArg(args, context, metric);
  return isSpreadsheetErrorValue(q) ? q : { train, season, q };
}

// FORECAST.SCORE(actual, forecast, metric, [train], [season], [q])
const scoreHandler: FunctionHandler = (args, context) => {
  const metric = wordFrom(context.evaluateFormula(requiredArg(context, args, METRIC_AT)), FORECAST_METRICS);
  if (isSpreadsheetErrorValue(metric)) return metric;
  const points = forecastPoints(args, context, metric);
  if (isSpreadsheetErrorValue(points)) return points;
  const options = forecastOptions(args, context, metric);
  return isSpreadsheetErrorValue(options) ? options : finiteCell(forecastScore(metric, points, options));
};

/** DM.TEST's loss: "mse" (also when left out), "mae", "mad", "mape", or a power above 0 (#NUM! otherwise). */
function lossArg(args: string[], context: FunctionContext): Read<DmLoss> {
  if (isLeftOut(args, LOSS_AT)) return "mse";
  const value = context.evaluateFormula(requiredArg(context, args, LOSS_AT));
  if (typeof value === "number") return value > 0 && Number.isFinite(value) ? value : NUM_ERROR;
  return wordFrom(value, DM_LOSS_WORDS);
}

// DM.TEST(actual, forecast1, forecast2, [h], [loss], [harvey])
const dmHandler: FunctionHandler = (args, context) => {
  const columns = pointColumns([0, 1, 2].map((at) => columnAt(args, context, at)));
  if (isSpreadsheetErrorValue(columns)) return columns;
  const horizon = countArg(args, context, HORIZON_AT);
  if (isSpreadsheetErrorValue(horizon)) return horizon;
  const loss = lossArg(args, context);
  if (isSpreadsheetErrorValue(loss)) return loss;
  const harvey = booleanArg(args, context, HARVEY_AT);
  if (isSpreadsheetErrorValue(harvey)) return harvey;
  const result = dieboldMariano(columns[0] ?? [], columns[1] ?? [], columns[2] ?? [], horizon, loss, harvey);
  if (isSpreadsheetErrorValue(result)) return result;
  const answer: CellArray = [
    ["statistic", result.statistic],
    ["pvalue", result.pvalue],
    ["lags", result.lags],
  ];
  return answer;
};

[
  {
    name: "FORECAST.SCORE",
    handler: scoreHandler,
    minArgs: 3,
    maxArgs: 6,
    description:
      'A forecast\'s accuracy over a holdout, as utilsforecast\'s losses: "mase" and "rmsse" (scaled by the seasonal naive errors of train at season, 1 by default), "smape" (from 0 to 1), "wape", "pinball" (the quantile loss at q, 0.5 by default), or for an interval forecast (two columns, lower and upper) "coverage" and "winkler" (at level q, 0.95 by default); actual and forecast are paired by position, a pair with a blank cell left out (not an Excel function)',
    examples: ['FORECAST.SCORE(B51:B60, C51:C60, "mase", B2:B50, 12)', 'FORECAST.SCORE(B51:B60, D51:E60, "winkler", , , 0.9)'],
  },
  {
    name: "DM.TEST",
    handler: dmHandler,
    minArgs: 3,
    maxArgs: 6,
    description:
      'The Diebold-Mariano test that two forecasts of actual are equally accurate, as statsmodels\' diebold_mariano_test: the mean loss differential of forecast1 less forecast2 over its Newey-West error with max(h − 1, ⌈n^⅓⌉) lags, loss "mse" (the default), "mae", "mape" or a power p of |error|, against the normal or, with harvey TRUE, Harvey-Leybourne-Newbold against t; spills statistic, pvalue and lags beside their names (not an Excel function)',
    examples: ["DM.TEST(B2:B50, C2:C50, D2:D50)", 'DM.TEST(B2:B50, C2:C50, D2:D50, 3, "mae", TRUE)'],
    spills: true,
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
