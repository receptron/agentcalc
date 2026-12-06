/**
 * FORECAST.ETS, FORECAST.ETS.CONFINT, FORECAST.ETS.SEASONALITY and FORECAST.ETS.STAT: values over a timeline, read as
 * pairs (a blank value is a missing point), made a series one step apart and fitted with additive
 * Holt-Winters as Excel fits it. The rules live in forecast-ets-math.ts, etsHoltWinters.ts and forecast-ets-target.ts.
 */

import { holdsNumber } from "../numericCoercion";
import { functionRegistry, requiredArg, toNumber, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { normalQuantile } from "./distribution-math";
import { fitHoltWintersExcel, type HoltWintersFit } from "./etsHoltWinters";
import { aggregationOf, LAST_AGGREGATION, detectedSeasonality, regularSeries, type RegularSeries, type TimedValue } from "./forecast-ets-math";
import { etsStatistic } from "./forecast-ets-stat-math";
import { forecastAtTarget, intervalAtTarget, seasonLength, targetPosition, type TargetPosition } from "./forecast-ets-target";
import { numberArg, optionalNumberArg } from "./table-args";

const AUTO_SEASONALITY = 1;
const MAX_SEASONALITY_ARG = 8784;
const DEFAULT_CONFIDENCE = 0.95;
const FIT_CACHE_SIZE = 32;

const cellsOf = (arg: string, context: FunctionContext): CellValue[] =>
  (context.getRangeGrid ? context.getRangeGrid(arg) : [[context.evaluateFormula(arg)]]).flat();

/** One pair: a blank value is null (a missing point the time still places); a blank or non-number time, or a value that
 *  is not a number, is #VALUE!, and an error cell is that error. */
function pairOf(value: CellValue, time: CellValue): TimedValue | SpreadsheetError {
  if (isSpreadsheetErrorValue(time)) return time;
  if (isSpreadsheetErrorValue(value)) return value;
  if (!holdsNumber(time)) return VALUE_ERROR;
  if (value === "") return { time: toNumber(time), value: null };
  return holdsNumber(value) ? { time: toNumber(time), value: toNumber(value) } : VALUE_ERROR;
}

/** The values and the timeline as pairs; #N/A when they are not the same size. */
function pairsArg(args: string[], context: FunctionContext, at: number): TimedValue[] | SpreadsheetError {
  const values = cellsOf(requiredArg(context, args, at), context);
  const times = cellsOf(requiredArg(context, args, at + 1), context);
  if (values.length !== times.length) return NA_ERROR;
  const pairs = values.map((value, index) => pairOf(value, times[index] ?? ""));
  const error = pairs.find(isSpreadsheetErrorValue);
  if (error) return error;
  return pairs.filter((pair): pair is TimedValue => !isSpreadsheetErrorValue(pair));
}

/** A whole-number option from `low` to `high`, `fallback` when left out; #NUM! otherwise. */
function optionArg(args: string[], context: FunctionContext, index: number, fallback: number, high: number): number | SpreadsheetError {
  const value = optionalNumberArg(args, context, index, fallback);
  if (isSpreadsheetErrorValue(value)) return value;
  return Number.isInteger(value) && value >= 0 && value <= high ? value : NUM_ERROR;
}

/** The series the values and timeline at `at` make, by data_completion and aggregation at `optionsAt`. */
function seriesArg(args: string[], context: FunctionContext, at: number, optionsAt: number): RegularSeries | SpreadsheetError {
  const pairs = pairsArg(args, context, at);
  return isSpreadsheetErrorValue(pairs) ? pairs : seriesOf(pairs, args, context, optionsAt);
}

/** The series `pairs` make, by data_completion and aggregation at `optionsAt`. */
function seriesOf(pairs: TimedValue[], args: string[], context: FunctionContext, optionsAt: number): RegularSeries | SpreadsheetError {
  const completion = optionArg(args, context, optionsAt, 1, 1);
  if (isSpreadsheetErrorValue(completion)) return completion;
  const aggregation = optionArg(args, context, optionsAt + 1, 0, LAST_AGGREGATION);
  if (isSpreadsheetErrorValue(aggregation)) return aggregation;
  return regularSeries(pairs, aggregationOf(aggregation), completion === 0);
}

// A column of forecasts over one series would fit the same model in every cell; fitting is the slow part.
const fitCache = new Map<string, HoltWintersFit | SpreadsheetError>();

function cachedFit(values: readonly number[], season: number): HoltWintersFit | SpreadsheetError {
  const key = `${season}|${values.join(",")}`;
  const known = fitCache.get(key);
  if (known) return known;
  const fit = fitHoltWintersExcel(values, season) ?? NA_ERROR;
  if (fitCache.size >= FIT_CACHE_SIZE) fitCache.delete(fitCache.keys().next().value ?? "");
  fitCache.set(key, fit);
  return fit;
}

/** The fit of `series`, its seasonality read at `seasonalityAt`. */
function fitOf(series: RegularSeries, args: string[], context: FunctionContext, seasonalityAt: number): HoltWintersFit | SpreadsheetError {
  const seasonality = seasonalityArg(args, context, seasonalityAt);
  return isSpreadsheetErrorValue(seasonality) ? seasonality : fitWith(series, seasonality);
}

/** The seasonality argument: 1 (detect) when left out, a whole number up to 8784; #NUM! otherwise. */
const seasonalityArg = (args: string[], context: FunctionContext, at: number): number | SpreadsheetError =>
  optionArg(args, context, at, AUTO_SEASONALITY, MAX_SEASONALITY_ARG);

/** The fit of `series` with the seasonality argument `seasonality` (1 detects the season's length). */
const fitWith = (series: RegularSeries, seasonality: number): HoltWintersFit | SpreadsheetError =>
  cachedFit(
    series.values,
    seasonLength(seasonality, series.values.length, () => detectedSeasonality(series.values)),
  );

/** The series the values and timeline at `seriesAt` make and its fit, for a call whose seasonality is
 *  at `seasonalityAt` and its other options after it. */
function fittedSeries(
  args: string[],
  context: FunctionContext,
  seriesAt: number,
  seasonalityAt: number,
): { fit: HoltWintersFit; series: RegularSeries } | SpreadsheetError {
  const series = seriesArg(args, context, seriesAt, seasonalityAt + 1);
  if (isSpreadsheetErrorValue(series)) return series;
  const fit = fitOf(series, args, context, seasonalityAt);
  return isSpreadsheetErrorValue(fit) ? fit : { fit, series };
}

/** The fit, the series' length, and where `target` falls on its grid, for a call whose seasonality is at
 *  `seasonalityAt` and its other options after it. */
function forecastArgs(
  target: number,
  args: string[],
  context: FunctionContext,
  seasonalityAt: number,
): { fit: HoltWintersFit; length: number; target: TargetPosition } | SpreadsheetError {
  const fitted = fittedSeries(args, context, 1, seasonalityAt);
  if (isSpreadsheetErrorValue(fitted)) return fitted;
  const position = targetPosition(target, fitted.series.lastTime, fitted.series.step);
  return isSpreadsheetErrorValue(position) ? position : { fit: fitted.fit, length: fitted.series.values.length, target: position };
}

const forecastEtsHandler: FunctionHandler = (args, context) => {
  const target = numberArg(args, context, 0);
  if (isSpreadsheetErrorValue(target)) return target;
  const forecast = forecastArgs(target, args, context, 3);
  return isSpreadsheetErrorValue(forecast) ? forecast : forecastAtTarget(forecast.fit, forecast.length, forecast.target);
};

/** FORECAST.ETS.CONFINT: confidence from 0 (a zero-width interval) up to but not including 1, read after the target. */
const confintHandler: FunctionHandler = (args, context) => {
  const target = numberArg(args, context, 0);
  if (isSpreadsheetErrorValue(target)) return target;
  const confidence = optionalNumberArg(args, context, 3, DEFAULT_CONFIDENCE);
  if (isSpreadsheetErrorValue(confidence)) return confidence;
  if (!(confidence >= 0 && confidence < 1)) return NUM_ERROR;
  const forecast = forecastArgs(target, args, context, 4);
  return isSpreadsheetErrorValue(forecast) ? forecast : intervalAtTarget(forecast.fit, forecast.target, normalQuantile((1 + confidence) / 2));
};

const seasonalityHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0, 2);
  return isSpreadsheetErrorValue(series) ? series : detectedSeasonality(series.values);
};

const STAT_SEASONALITY_AT = 3;

/** FORECAST.ETS.STAT: each argument read left to right, its first error the answer; then the fit. */
const statHandler: FunctionHandler = (args, context) => {
  const pairs = pairsArg(args, context, 0);
  if (isSpreadsheetErrorValue(pairs)) return pairs;
  const type = numberArg(args, context, 2);
  if (isSpreadsheetErrorValue(type)) return type;
  const seasonality = seasonalityArg(args, context, STAT_SEASONALITY_AT);
  if (isSpreadsheetErrorValue(seasonality)) return seasonality;
  const series = seriesOf(pairs, args, context, STAT_SEASONALITY_AT + 1);
  if (isSpreadsheetErrorValue(series)) return series;
  const fit = fitWith(series, seasonality);
  if (isSpreadsheetErrorValue(fit)) return fit;
  return etsStatistic(type, fit, series.step);
};

const SERIES_ARGS = "values over a timeline with a constant step";

const FORECAST_ETS_FUNCTIONS = [
  {
    name: "FORECAST.ETS",
    handler: forecastEtsHandler,
    minArgs: 3,
    maxArgs: 6,
    description: `Returns the forecast at target_date of ${SERIES_ARGS}, by additive Holt-Winters fitted as Excel fits it (seasonality 1 detects it, 0 has none)`,
    examples: ["FORECAST.ETS(A50, B2:B49, A2:A49)", "FORECAST.ETS(A50, B2:B49, A2:A49, 12)"],
  },
  {
    name: "FORECAST.ETS.CONFINT",
    handler: confintHandler,
    minArgs: 3,
    maxArgs: 7,
    description: `Returns the half-width of the confidence interval (95% unless given) around FORECAST.ETS's forecast at target_date of ${SERIES_ARGS}`,
    examples: ["FORECAST.ETS.CONFINT(A50, B2:B49, A2:A49)", "FORECAST.ETS.CONFINT(A50, B2:B49, A2:A49, 0.9, 12)"],
  },
  {
    name: "FORECAST.ETS.SEASONALITY",
    handler: seasonalityHandler,
    minArgs: 2,
    maxArgs: 4,
    description: `Returns the season's length FORECAST.ETS detects in ${SERIES_ARGS} (0 when there is none)`,
    examples: ["FORECAST.ETS.SEASONALITY(B2:B49, A2:A49)"],
  },
  {
    name: "FORECAST.ETS.STAT",
    handler: statHandler,
    minArgs: 3,
    maxArgs: 6,
    description: `Returns a statistic of FORECAST.ETS's fit to ${SERIES_ARGS}: 1 alpha, 2 beta, 3 gamma, 4 MASE, 5 SMAPE, 6 MAE, 7 RMSE, 8 the step`,
    examples: ["FORECAST.ETS.STAT(B2:B49, A2:A49, 1)", "FORECAST.ETS.STAT(B2:B49, A2:A49, 8)"],
  },
];

FORECAST_ETS_FUNCTIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
