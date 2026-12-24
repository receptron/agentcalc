/**
 * FORECAST.ETS, FORECAST.ETS.CONFINT, FORECAST.ETS.SEASONALITY and FORECAST.ETS.STAT: values over a timeline, read as
 * pairs, made a series on a regular grid and fitted with additive Holt-Winters as Excel fits it. The rules live in
 * etsSeries.ts, etsDetect.ts, etsHoltWinters.ts and forecast-ets-target.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { normalQuantile } from "./distribution-math";
import { AGGREGATION } from "./etsGrid";
import { fitHoltWintersExcel, type HoltWintersFit } from "./etsHoltWinters";
import { cellsError, keptCells, prepareSeries, type PreparedSeries, type SeriesSide } from "./etsSeries";
import { detectedSeasonality } from "./etsDetect";
import { etsStatistic } from "./forecast-ets-stat-math";
import { forecastAtTarget, intervalAtTarget, seasonLength, targetOnTimeline, type TargetPosition } from "./forecast-ets-target";
import { isGridReference, numberArg, optionalNumberArg } from "./table-args";
import { inReadOrder, readsTableFirst } from "./tableReadOrder";

const AUTO_SEASONALITY = 1;
const MAX_SEASONALITY_ARG = 8784;
const DEFAULT_CONFIDENCE = 0.95;
const FIT_CACHE_SIZE = 32;
const LAST_AGGREGATION = AGGREGATION.sum;

/** A table argument's cells in reading order; a reference reaching past the sheet kept as its stored cells, so its
 *  blank places are never laid out. */
function cellsOf(arg: string, context: FunctionContext): SeriesSide {
  const sparse = isGridReference(arg.trim()) ? context.getSparseRangeValues?.(arg.trim()) : null;
  if (sparse) return sparse;
  return (context.getRangeGrid ? context.getRangeGrid(arg) : [[context.evaluateFormula(arg)]]).flat();
}

/** The values and the timeline cells. */
interface SeriesCells {
  values: SeriesSide;
  times: SeriesSide;
}

/** The cells at `at` and after it; #N/A when they are not the same size, or the first error cell's error. */
function cellsArg(args: string[], context: FunctionContext, at: number): SeriesCells | SpreadsheetError {
  const values = cellsOf(requiredArg(context, args, at), context);
  const times = cellsOf(requiredArg(context, args, at + 1), context);
  return cellsError(values, times) ?? { values, times };
}

/** A whole-number option from `low` to `high`, `fallback` when left out; #NUM! otherwise. */
function optionArg(args: string[], context: FunctionContext, index: number, fallback: number, high: number): number | SpreadsheetError {
  const value = optionalNumberArg(args, context, index, fallback);
  if (isSpreadsheetErrorValue(value)) return value;
  return Number.isInteger(value) && value >= 0 && value <= high ? value : NUM_ERROR;
}

/** The series the values and timeline at `at` make, by data_completion and aggregation at `optionsAt`. */
function seriesArg(args: string[], context: FunctionContext, at: number, optionsAt: number): PreparedSeries | SpreadsheetError {
  const cells = cellsArg(args, context, at);
  return isSpreadsheetErrorValue(cells) ? cells : seriesOf(cells, args, context, optionsAt);
}

/** data_completion and aggregation. */
interface SeriesOptions {
  completion: number;
  aggregation: number;
}

/** data_completion and aggregation at `optionsAt`. */
function seriesOptions(args: string[], context: FunctionContext, optionsAt: number): SeriesOptions | SpreadsheetError {
  const completion = optionArg(args, context, optionsAt, 1, 1);
  if (isSpreadsheetErrorValue(completion)) return completion;
  const aggregation = optionArg(args, context, optionsAt + 1, 0, LAST_AGGREGATION);
  return isSpreadsheetErrorValue(aggregation) ? aggregation : { completion, aggregation };
}

/** The series `cells` make by `options` (an aggregation of 0 is AVERAGE, as 1 is). */
const preparedSeries = (cells: SeriesCells, { completion, aggregation }: SeriesOptions): PreparedSeries | SpreadsheetError =>
  prepareSeries(cells.values, cells.times, completion, Math.max(aggregation, AGGREGATION.average));

/** The series `cells` make, by data_completion and aggregation at `optionsAt`. */
function seriesOf(cells: SeriesCells, args: string[], context: FunctionContext, optionsAt: number): PreparedSeries | SpreadsheetError {
  const options = seriesOptions(args, context, optionsAt);
  return isSpreadsheetErrorValue(options) ? options : preparedSeries(cells, options);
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
function fitOf(series: PreparedSeries, args: string[], context: FunctionContext, seasonalityAt: number): HoltWintersFit | SpreadsheetError {
  const seasonality = seasonalityArg(args, context, seasonalityAt);
  return isSpreadsheetErrorValue(seasonality) ? seasonality : fitWith(series, seasonality);
}

/** The seasonality argument: 1 (detect) when left out, a whole number up to 8784; #NUM! otherwise. */
const seasonalityArg = (args: string[], context: FunctionContext, at: number): number | SpreadsheetError =>
  optionArg(args, context, at, AUTO_SEASONALITY, MAX_SEASONALITY_ARG);

/** The fit of `series` with the seasonality argument `seasonality` (1 detects the season's length). */
const fitWith = (series: PreparedSeries, seasonality: number): HoltWintersFit | SpreadsheetError =>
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
): { fit: HoltWintersFit; series: PreparedSeries } | SpreadsheetError {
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
  const position = targetOnTimeline(target, fitted.series.timeline);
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
const STAT_TABLES = [0, 1];

/** FORECAST.ETS.STAT's one-value arguments, read left to right. */
interface StatOptions extends SeriesOptions {
  type: number;
  seasonality: number;
}

function statOptions(args: string[], context: FunctionContext): StatOptions | SpreadsheetError {
  const type = numberArg(args, context, 2);
  if (isSpreadsheetErrorValue(type)) return type;
  const seasonality = seasonalityArg(args, context, STAT_SEASONALITY_AT);
  if (isSpreadsheetErrorValue(seasonality)) return seasonality;
  const options = seriesOptions(args, context, STAT_SEASONALITY_AT + 1);
  return isSpreadsheetErrorValue(options) ? options : { type, seasonality, ...options };
}

/** The first error cell of the tables written as values, which Excel evaluates up front. */
const writtenTableError = (tables: readonly string[], cells: readonly SeriesSide[]): SpreadsheetError | undefined =>
  cells
    .filter((_, index) => readsTableFirst(tables[index] ?? ""))
    .flatMap((side) => keptCells(side).values)
    .find(isSpreadsheetErrorValue);

/** FORECAST.ETS.STAT: values and timeline of different sizes are #N/A; then their error cells and the one-value
 *  arguments, these first when either table is a reference (a table written as a value still fails first); then the fit. */
const statHandler: FunctionHandler = (args, context) => {
  const tables = STAT_TABLES.map((index) => requiredArg(context, args, index));
  const [values = [], times = []] = tables.map((table) => cellsOf(table, context));
  if (keptCells(values).size !== keptCells(times).size) return NA_ERROR;
  const read = inReadOrder(
    tables.every(readsTableFirst),
    () => cellsError(values, times) ?? { values, times },
    () => writtenTableError(tables, [values, times]) ?? statOptions(args, context),
  );
  if (isSpreadsheetErrorValue(read)) return read;
  const [cells, options] = read;
  const series = preparedSeries(cells, options);
  if (isSpreadsheetErrorValue(series)) return series;
  const fit = fitWith(series, options.seasonality);
  return isSpreadsheetErrorValue(fit) ? fit : etsStatistic(options.type, fit, series.timeline.step);
};

const SERIES_ARGS = "values over a timeline with a regular step (days, months, quarters or years)";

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
