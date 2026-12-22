/**
 * ARIMA.AUTO: not an Excel or Google Sheets function; R forecast's auto.arima search (stepwise) over the engine's
 * ARIMA fits, as arima-auto-math.ts lays it out. The series is read as ARIMA reads it, with no point missing.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { scaledBy, scaleExponent } from "./pairScale";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellValue, FormulaValue } from "../types";
import { fitted, horizonArg, pointsArg } from "./arima";
import { arimaSpecOf, enoughPoints, leastPoints, trendNames, withTrend, type Trend } from "./arima-args-math";
import {
  differenced,
  budgetedSearch,
  differencesNeeded,
  isConstant,
  type Measured,
  nearUnitRoot,
  searchBounds,
  seasonalDifferencesNeeded,
  seasonalStrength,
  type AutoOrders,
  type Visit,
} from "./arima-auto-math";
import { arimaForecasts, fitArima, type ArimaFit } from "./arima-fit-math";
import { armaStates, differencingStates, reducedAr, reducedMa, splitParams, type ArimaSpec } from "./arima-model-math";
import { arimaCriteria, arimaNames, forecastTable, summaryTable } from "./arima-table-math";
import { kpssTest } from "./kpss-math";
import type { Matrix } from "./matrix-math";
import { stlConfig, stlDecompose } from "./stl-math";
import { optionalNumberArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

const CRITERIA = ["aicc", "aic", "bic"] as const;
type Criterion = (typeof CRITERIA)[number];
const PARTS = ["forecast", "summary", "models"] as const;
type Part = (typeof PARTS)[number];
const MODELS_HEADER = ["model", "Log Likelihood", "AIC", "AICc", "BIC"];
// forecast's ndiffs: ur.kpss with trunc(3√n / 13) lags.
const KPSS_LAG_SCALE = 3 / 13;
// mstl's first seasonal window and stl's non-robust inner passes, which nsdiffs' seasonal strength reads.
const STRENGTH_STL = { seasonal: 11, innerIter: 2, outerIter: 0 };
// auto.arima falls back to AIC for this few points.
const AIC_ONLY_POINTS = 3;
// The most filter work (optimiser steps × points × states²) one search may spend over all its candidates.
const WORK_BUDGET = 5e8;

/** The differencing the search keeps fixed, and the season. */
interface Differencing {
  d: number;
  seasonalD: number;
  period: number;
}

/** One fitted candidate: its model, fit and criteria. */
interface Fitted {
  spec: ArimaSpec;
  trend: Trend;
  regressors: Matrix;
  fit: ArimaFit;
  criteria: ReturnType<typeof arimaCriteria>;
  logLikelihood: number;
  /** Whether myarima's root screen lets the model be chosen. */
  eligible: boolean;
}

/** ARIMA.AUTO's period: left out or 1 for no season, else a whole number from 2; #NUM! otherwise. */
function periodArg(args: string[], context: FunctionContext): Read<number> {
  const period = optionalNumberArg(args, context, 1, 1);
  if (isSpreadsheetErrorValue(period)) return period;
  return period === 1 || (Number.isInteger(period) && period >= 2) ? period : NUM_ERROR;
}

/** The KPSS p-value of a series (level, forecast's lags), null where the test cannot be taken. */
function kpssPValue(series: readonly number[]): number | null {
  const table = kpssTest(series, "c", Math.trunc(KPSS_LAG_SCALE * Math.sqrt(series.length)));
  const pvalue = isSpreadsheetErrorValue(table) ? null : table[1]?.[1];
  return typeof pvalue === "number" && Number.isFinite(pvalue) ? pvalue : null;
}

/** The seasonal strength of an STL decomposition with mstl's window; 0 where STL cannot take the period. */
function strengthOf(period: number): (series: readonly number[]) => number {
  return (series) => {
    const config = stlConfig({ period, ...STRENGTH_STL });
    if (isSpreadsheetErrorValue(config)) return 0;
    // The strength is a ratio of variances, so a power-of-two rescale changes nothing but keeps them finite.
    const parts = stlDecompose(scaledBy(series, scaleExponent(series)), config);
    return seasonalStrength(parts.seasonal, parts.resid);
  };
}

const seasonallyDifferenced = (values: readonly number[], period: number): number[] => values.slice(period).map((value, at) => value - (values[at] ?? 0));

/** D, then d over the seasonally differenced series. */
function differencingOf(values: readonly number[], period: number): Differencing {
  const seasonalD = seasonalDifferencesNeeded(values, period, strengthOf(period));
  const deseasoned = seasonalD === 0 ? [...values] : seasonallyDifferenced(values, period);
  return { d: differencesNeeded(deseasoned, kpssPValue), seasonalD, period };
}

/** Whether the series is constant once differenced as chosen: auto.arima then fits a fixed deterministic model, which
 *  a likelihood with no innovation variance cannot. */
function deterministic(values: readonly number[], { d, seasonalD, period }: Differencing): boolean {
  const deseasoned = seasonalD === 0 ? [...values] : seasonallyDifferenced(values, period);
  const series = Array.from({ length: d }).reduce<number[]>((current) => differenced(current), deseasoned);
  return isConstant(series);
}

/** The trend a candidate's constant stands for: a mean without differencing, a drift with one difference. */
const trendOf = (orders: AutoOrders, differencing: Differencing): Trend => (!orders.constant ? "n" : differencing.d + differencing.seasonalD === 0 ? "c" : "t");

/** A candidate fitted as ARIMA fits it, its work told to `meter` in units of points × states²; null where the series
 *  is too short for it or the fit fails. */
function fitCandidate(values: number[], orders: AutoOrders, differencing: Differencing, meter: (work: number) => void): Fitted | null {
  const trend = trendOf(orders, differencing);
  const regressors = withTrend(
    trend,
    0,
    values.map((): number[] => []),
  );
  const { d, seasonalD, period } = differencing;
  const seasonal = period > 1 ? [orders.seasonalP, seasonalD, orders.seasonalQ, period] : [0, 0, 0, 0];
  const spec = arimaSpecOf([orders.p, d, orders.q], seasonal, regressors[0]?.length ?? 0);
  if (isSpreadsheetErrorValue(spec) || enoughPoints(values, leastPoints(spec)) !== null) return null;
  const states = differencingStates(spec) + armaStates(spec);
  const fit = fitArima(spec, { observations: values, regressors }, (steps) => meter(steps * values.length * states * states));
  if (isSpreadsheetErrorValue(fit)) return null;
  const logLikelihood = fit.filtered.logLikelihood;
  const criteria = arimaCriteria({ params: fit.params, logLikelihood, points: values.length, burn: differencingStates(spec) });
  const params = splitParams(spec, fit.params);
  return { spec, trend, regressors, fit, criteria, logLikelihood, eligible: !nearUnitRoot(reducedAr(spec, params), reducedMa(spec, params)) };
}

/** forecast's arima.string: ARIMA(p,d,q), then (P,D,Q)[s] where any of those is not 0, then with a non-zero mean, a
 *  drift, or, undifferenced without a constant, a zero mean. */
function modelLabel(orders: AutoOrders, differencing: Differencing): string {
  const { d, seasonalD, period } = differencing;
  const seasonalOrders = [orders.seasonalP, seasonalD, orders.seasonalQ];
  const seasonal = period > 1 && seasonalOrders.some((order) => order > 0) ? `(${seasonalOrders.join(",")})[${period}]` : "";
  const undifferenced = d + seasonalD === 0;
  const constant = orders.constant ? (undifferenced ? " with non-zero mean" : " with drift") : undifferenced ? " with zero mean" : "";
  return `ARIMA(${orders.p},${d},${orders.q})${seasonal}${constant}`;
}

const finiteOrNum = (value: number): CellValue => (Number.isFinite(value) ? value : NUM_ERROR);

/** A model row: its label, log-likelihood and criteria (#NUM! where the fit failed or the root screen excludes it). */
function modelRow(visit: Visit, fit: Fitted | null, differencing: Differencing): CellValue[] {
  const label = modelLabel(visit.orders, differencing);
  if (fit === null || !fit.eligible) return [label, NUM_ERROR, NUM_ERROR, NUM_ERROR, NUM_ERROR];
  return [label, ...[fit.logLikelihood, fit.criteria.aic, fit.criteria.aicc, fit.criteria.bic].map(finiteOrNum)];
}

/** The part asked for, from the chosen model. */
function autoAnswer(values: number[], chosen: Fitted, label: string, part: Exclude<Part, "models">, horizon: number): FormulaValue {
  if (part === "summary") {
    const summary = { names: arimaNames(chosen.spec, trendNames(chosen.trend)), params: chosen.fit.params, covariance: chosen.fit.covariance };
    const counts = { logLikelihood: chosen.logLikelihood, points: values.length, burn: differencingStates(chosen.spec) };
    return fitted([["model", label, "", "", "", "", ""], ...summaryTable({ ...summary, ...counts })]);
  }
  const future = withTrend(
    chosen.trend,
    values.length,
    Array.from({ length: horizon }, (): number[] => []),
  );
  const forecasts = arimaForecasts(chosen.spec, { observations: values, regressors: chosen.regressors }, chosen.fit.params, future);
  return forecasts ? fitted(forecastTable(forecasts)) : NUM_ERROR;
}

/** The series with no point missing; a missing point is #VALUE!, since the tests that pick d and D need them all. */
function completeSeries(args: string[], context: FunctionContext): Read<number[]> {
  const points = pointsArg(args, context);
  if (isSpreadsheetErrorValue(points)) return points;
  const values = points.values.filter((value): value is number => value !== null);
  if (values.length !== points.values.length) return VALUE_ERROR;
  return enoughPoints(values, 1) ?? values;
}

export interface AutoOptions {
  period: number;
  horizon: number;
  criterion: Criterion;
  part: Part;
}

function autoOptions(args: string[], context: FunctionContext): Read<AutoOptions> {
  const period = periodArg(args, context);
  if (isSpreadsheetErrorValue(period)) return period;
  const horizon = horizonArg(args, context, 2);
  if (isSpreadsheetErrorValue(horizon)) return horizon;
  const criterion = wordArg(args, context, 3, CRITERIA, "aicc");
  if (isSpreadsheetErrorValue(criterion)) return criterion;
  const part = wordArg(args, context, 4, PARTS, "forecast");
  return isSpreadsheetErrorValue(part) ? part : { period, horizon, criterion, part };
}

/** The search over the series: each candidate fitted once, and the models visited with the chosen one. */
function searched(values: number[], options: AutoOptions, differencing: Differencing, budget: number) {
  const fits = new Map<string, Fitted | null>();
  const keyOf = (orders: AutoOrders): string => JSON.stringify(orders);
  const measure = (orders: AutoOrders): Measured => {
    const spent = { work: 0 };
    const fit = fitCandidate(values, orders, differencing, (work) => (spent.work += work));
    fits.set(keyOf(orders), fit);
    const value = fit?.eligible ? fit.criteria[values.length <= AIC_ONLY_POINTS ? "aic" : options.criterion] : undefined;
    return { criterion: value !== undefined && Number.isFinite(value) ? value : null, work: spent.work };
  };
  const bounds = searchBounds(values.length, differencing.period, differencing.d + differencing.seasonalD <= 1);
  const { visits, best, stopped } = budgetedSearch(bounds, measure, budget);
  return { visits, best, stopped, fitOf: (orders: AutoOrders): Fitted | null => fits.get(keyOf(orders)) ?? null };
}

/** ARIMA.AUTO's answer for a complete series and read options, its search held to budget units of work. */
export function arimaAutoOf(values: number[], options: AutoOptions, budget = WORK_BUDGET) {
  const differencing = differencingOf(values, options.period);
  if (deterministic(values, differencing)) return DIV_ZERO_ERROR;
  const { visits, best, stopped, fitOf } = searched(values, options, differencing, budget);
  if (stopped) return NUM_ERROR;
  if (options.part === "models") return fitted([MODELS_HEADER, ...visits.map((visit) => modelRow(visit, fitOf(visit.orders), differencing))]);
  const chosen = best === undefined ? null : fitOf(best.orders);
  if (best === undefined || chosen === null) return NUM_ERROR;
  return autoAnswer(values, chosen, modelLabel(best.orders, differencing), options.part, options.horizon);
}

// ARIMA.AUTO(values, [period], [horizon], [criterion], [part])
const arimaAutoHandler: FunctionHandler = (args, context) => {
  const values = completeSeries(args, context);
  if (isSpreadsheetErrorValue(values)) return values;
  const options = autoOptions(args, context);
  return isSpreadsheetErrorValue(options) ? options : arimaAutoOf(values, options);
};

functionRegistry.register({
  name: "ARIMA.AUTO",
  handler: arimaAutoHandler,
  minArgs: 1,
  maxArgs: 5,
  category: "Statistical",
  spills: true,
  description:
    'Chooses an ARIMA model as R forecast\'s auto.arima does (stepwise): one seasonal difference when an STL decomposition finds a strong season, then d by repeated KPSS tests, then p, q (up to 5) and, with a period, P, Q (up to 2) and a constant, each candidate fitted as ARIMA fits it, by the least criterion ("aicc" by default, "aic" or "bic"); part "forecast" (the default) spills the chosen model\'s forecast as ARIMA does, "summary" its label and ARIMA summary, "models" every model tried in order with its criteria (not an Excel function)',
  examples: ["ARIMA.AUTO(B2:B100)", 'ARIMA.AUTO(B2:B145, 12, 12, "aicc", "summary")'],
});
