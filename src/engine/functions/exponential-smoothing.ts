/**
 * ETS, HOLTWINTERS and THETA: not Excel or Google Sheets functions; statsmodels' ETSModel, Holt-Winters
 * ExponentialSmoothing and ThetaModel. The series is one row or one column of numbers, read as ARIMA reads it, with
 * no point missing. The rules live in the ets-*-math.ts, holt-winters-*-math.ts and theta-math.ts files.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { finiteOrNum, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellValue, FormulaValue } from "../types";
import { fitted, horizonArg, pointsArg } from "./arima";
import { enoughPoints } from "./arima-args-math";
import { etsForecastTable, etsSummaryTable, reachesHorizon } from "./ets-forecast-math";
import { fitEts } from "./ets-fit-math";
import { etsSpecOf, isMultiplicative, type EtsSpec } from "./ets-model-math";
import { fitHoltWinters, hwForecastTable, hwSummaryTable } from "./holt-winters-fit-math";
import { hwSpecOf, isMultiplicativeHw, type HwSpec } from "./holt-winters-math";
import { isLeftOut, optionalNumberArg, type Read } from "./table-args";
import { fitTheta, thetaForecasts, type ThetaParts } from "./theta-math";
import { wordArg } from "./wordArg";

const PARTS = ["forecast", "summary"] as const;
type Part = (typeof PARTS)[number];

const TRENDS = ["n", "a", "ad", "m", "md"];
const SEASONS = ["n", "a", "m"];
const HW_CODES = TRENDS.flatMap((trend) => SEASONS.map((season) => trend + season));
const ETS_CODES = ["a", "m"].flatMap((error) => HW_CODES.map((code) => error + code));
const DEFAULT_SEED = 0;
const DEFAULT_THETA = 2;
const MAX_SEED = 2 ** 32 - 1;
const THETA_HEADER = ["forecast", "lower", "upper"];

/** The series: every point a number (a blank or #N/A point is #VALUE!). */
function seriesArg(args: string[], context: FunctionContext): Read<number[]> {
  const points = pointsArg(args, context);
  if (isSpreadsheetErrorValue(points)) return points;
  const values = points.values.filter((value): value is number => value !== null);
  return values.length === points.values.length ? values : VALUE_ERROR;
}

/** A period that may be left out. */
const periodArg = (args: string[], context: FunctionContext, at: number): Read<number | undefined> =>
  isLeftOut(args, at) ? undefined : optionalNumberArg(args, context, at, 0);

/** The fewest points a model accepts: two seasons with a season, else a point more than the states it starts from. */
const leastPoints = (spec: { trend: unknown; seasonal: unknown; period: number }): number => (spec.seasonal ? 2 * spec.period : spec.trend ? 3 : 2);

/** #NUM! when a multiplicative part meets a value at or below 0, or the series is too short or too long; else null. */
const unfit = (values: readonly number[], multiplicative: boolean, least: number): FormulaValue | null =>
  multiplicative && values.some((value) => value <= 0) ? NUM_ERROR : enoughPoints(values, least);

function etsAnswer(spec: EtsSpec, values: number[], part: Part, horizon: number, seed: number): FormulaValue {
  if (part === "forecast" && !reachesHorizon(spec, horizon)) return NUM_ERROR;
  const fit = fitEts(spec, values);
  if (isSpreadsheetErrorValue(fit)) return fit;
  if (part === "summary") return fitted(etsSummaryTable(spec, fit.internal, fit.logLikelihood, values.length));
  return fitted(etsForecastTable({ spec, internal: fit.internal, path: fit.path, values, horizon, seed }));
}

/** A whole seed numpy's RandomState accepts (0 to 2³² − 1); #NUM! otherwise. */
const seedOf = (value: number): Read<number> => (Number.isInteger(value) && value >= 0 && value <= MAX_SEED ? value : NUM_ERROR);

// ETS(values, model, [period], [horizon], [part], [seed])
const etsHandler: FunctionHandler = (args, context) => {
  const values = seriesArg(args, context);
  if (isSpreadsheetErrorValue(values)) return values;
  const code = wordArg(args, context, 1, ETS_CODES, "ann");
  if (isSpreadsheetErrorValue(code)) return code;
  const period = periodArg(args, context, 2);
  if (isSpreadsheetErrorValue(period)) return period;
  const horizon = horizonArg(args, context, 3);
  if (isSpreadsheetErrorValue(horizon)) return horizon;
  const part = wordArg(args, context, 4, PARTS, "forecast");
  if (isSpreadsheetErrorValue(part)) return part;
  const seed = optionalNumberArg(args, context, 5, DEFAULT_SEED);
  if (isSpreadsheetErrorValue(seed)) return seed;
  const spec = etsSpecOf(code, period);
  if (isSpreadsheetErrorValue(spec)) return spec;
  const checked = seedOf(seed);
  if (isSpreadsheetErrorValue(checked)) return checked;
  return unfit(values, isMultiplicative(spec), leastPoints(spec)) ?? etsAnswer(spec, values, part, horizon, checked);
};

function holtWintersAnswer(spec: HwSpec, values: number[], part: Part, horizon: number): FormulaValue {
  const fit = fitHoltWinters(spec, values);
  if (isSpreadsheetErrorValue(fit)) return fit;
  return fitted(part === "summary" ? hwSummaryTable(spec, fit, values.length) : hwForecastTable(spec, fit, values, horizon));
}

// HOLTWINTERS(values, [model], [period], [horizon], [part])
const holtWintersHandler: FunctionHandler = (args, context) => {
  const values = seriesArg(args, context);
  if (isSpreadsheetErrorValue(values)) return values;
  const code = wordArg(args, context, 1, HW_CODES, "nn");
  if (isSpreadsheetErrorValue(code)) return code;
  const period = periodArg(args, context, 2);
  if (isSpreadsheetErrorValue(period)) return period;
  const horizon = horizonArg(args, context, 3);
  if (isSpreadsheetErrorValue(horizon)) return horizon;
  const part = wordArg(args, context, 4, PARTS, "forecast");
  if (isSpreadsheetErrorValue(part)) return part;
  const spec = hwSpecOf(code, period);
  if (isSpreadsheetErrorValue(spec)) return spec;
  return unfit(values, isMultiplicativeHw(spec), leastPoints(spec)) ?? holtWintersAnswer(spec, values, part, horizon);
};

function thetaAnswer(parts: ThetaParts, points: number, part: Part, horizon: number, theta: number): FormulaValue {
  if (part === "summary")
    return fitted([
      ["b0", parts.b0],
      ["alpha", parts.alpha],
    ]);
  const rows: CellValue[][] = thetaForecasts(parts, points, horizon, theta).map((row) => row.map(finiteOrNum));
  return fitted([THETA_HEADER, ...rows]);
}

/** A period of at least 2 that leaves two full seasons, or left out; #NUM! otherwise. */
const thetaPeriod = (period: number | undefined, points: number): Read<number | undefined> =>
  period === undefined || (Number.isInteger(period) && period >= 2 && points >= 2 * period) ? period : NUM_ERROR;

// THETA(values, [period], [horizon], [theta], [part])
const thetaHandler: FunctionHandler = (args, context) => {
  const values = seriesArg(args, context);
  if (isSpreadsheetErrorValue(values)) return values;
  const period = periodArg(args, context, 1);
  if (isSpreadsheetErrorValue(period)) return period;
  const horizon = horizonArg(args, context, 2);
  if (isSpreadsheetErrorValue(horizon)) return horizon;
  const theta = optionalNumberArg(args, context, 3, DEFAULT_THETA);
  if (isSpreadsheetErrorValue(theta)) return theta;
  const part = wordArg(args, context, 4, PARTS, "forecast");
  if (isSpreadsheetErrorValue(part)) return part;
  const checked = thetaPeriod(period, values.length);
  if (isSpreadsheetErrorValue(checked)) return checked;
  if (!(theta >= 1) || !Number.isFinite(theta)) return NUM_ERROR;
  const parts = enoughPoints(values, leastPoints({ trend: true, seasonal: null, period: 0 })) ?? fitTheta(values, checked);
  return isSpreadsheetErrorValue(parts) ? parts : thetaAnswer(parts, values.length, part, horizon, theta);
};

functionRegistry.register({
  name: "ETS",
  handler: etsHandler,
  minArgs: 2,
  maxArgs: 6,
  category: "Statistical",
  spills: true,
  description:
    'Fits an ETS exponential smoothing model by maximum likelihood, as statsmodels\' ETSModel: model is the error, trend and seasonal code ("ANN", "AAdN", "MAdM", …), period the season\'s length. part "forecast" (the default) spills the next horizon points\' mean with 95% bounds (closed form for ANN, AAN, AAdN, ANA, AAA and AAdA; else 1000 paths simulated from numpy\'s RandomState(seed)); "summary" spills the parameters, log-likelihood, AIC, AICc and BIC (not an Excel function)',
  examples: ['ETS(B2:B120, "MAdM", 12, 6)', 'ETS(B2:B60, "AAdN", , 4, "summary")'],
});

functionRegistry.register({
  name: "HOLTWINTERS",
  handler: holtWintersHandler,
  minArgs: 1,
  maxArgs: 5,
  category: "Statistical",
  spills: true,
  description:
    'Fits Holt-Winters exponential smoothing by least squares, as statsmodels\' holtwinters ExponentialSmoothing: model is the trend and seasonal code ("NN" simple smoothing by default, "AdN" Holt damped, "AM" or "AdM" Holt-Winters multiplicative, …), period the season\'s length. part "forecast" (the default) spills the next horizon points; "summary" spills the parameters, SSE, AIC, AICc and BIC (not an Excel function)',
  examples: ['HOLTWINTERS(B2:B120, "AdM", 12, 6)', 'HOLTWINTERS(B2:B60, "AdN", , 3, "summary")'],
});

functionRegistry.register({
  name: "THETA",
  handler: thetaHandler,
  minArgs: 1,
  maxArgs: 5,
  category: "Statistical",
  spills: true,
  description:
    'Forecasts by the Theta method, as statsmodels\' ThetaModel: with a period the series is tested for seasonality and deseasonalised; part "forecast" (the default) spills the next horizon points with 95% prediction bounds, "summary" the drift b0 and the smoothing alpha; theta (default 2) weights the drift (not an Excel function)',
  examples: ["THETA(B2:B120, 12, 6)", "THETA(B2:B60, , 4, 3)"],
});
