/**
 * MAXDRAWDOWN, CAGR, VOLATILITY, SHARPE, SORTINO, VAR.HIST, VAR.PARAM, CVAR and CAPM.BETA: not Excel or
 * Sheets functions; risk metrics over a price or return series, read as the time series functions read
 * theirs (one row or column of numbers; a blank or text #VALUE!). The rules live in risk-metrics-math.ts.
 */

import { functionRegistry, type FunctionDefinition, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import {
  compoundGrowth,
  conditionalVar,
  CVAR_METHODS,
  historicalVar,
  marketBeta,
  maxDrawdown,
  parametricVar,
  sharpeRatio,
  sortinoRatio,
  volatility,
} from "./risk-metrics-math";
import { allRead, optionalNumberArg } from "./table-args";
import { seriesArg } from "./time-series";
import { wordArg } from "./wordArg";

type Answer = number | SpreadsheetError;

const NO_ANNUALISING = 1;
const DEFAULT_CONFIDENCE = 0.95;
const AFTER_SERIES = 1;
const AFTER_LEVEL = 2;

/** A metric of the series in the first argument and the numbers after it, each left out as its fallback. */
const seriesHandler =
  (fallbacks: readonly number[], metric: (values: readonly number[], options: readonly number[]) => Answer): FunctionHandler =>
  (args, context) => {
    const series = seriesArg(args, context, 0);
    if (isSpreadsheetErrorValue(series)) return series;
    const options = allRead(fallbacks.map((fallback, at) => optionalNumberArg(args, context, AFTER_SERIES + at, fallback)));
    return isSpreadsheetErrorValue(options) ? options : metric(series.values, options);
  };

// CVAR(returns, [confidence], [method]): the method is read after the series and the confidence.
const cvarHandler: FunctionHandler = (args, context) =>
  seriesHandler([DEFAULT_CONFIDENCE], (values, [confidence = DEFAULT_CONFIDENCE]) => {
    const method = wordArg(args, context, AFTER_LEVEL, CVAR_METHODS, "historical");
    return isSpreadsheetErrorValue(method) ? method : conditionalVar(values, confidence, method);
  })(args, context);

// CAPM.BETA(returns, benchmark)
const betaHandler: FunctionHandler = (args, context) => {
  const returns = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(returns)) return returns;
  const benchmark = seriesArg(args, context, 1);
  return isSpreadsheetErrorValue(benchmark) ? benchmark : marketBeta(returns.values, benchmark.values);
};

const PER_YEAR = "periods_per_year (default 1, no annualising; 252 for daily, 12 for monthly) scales by √periods_per_year";
const CONFIDENCE = "confidence (default 0.95) in (0, 1), else #NUM!";
const NOT_EXCEL = "(not an Excel function)";

const DEFINITIONS: FunctionDefinition[] = [
  {
    name: "MAXDRAWDOWN",
    handler: seriesHandler([], (prices) => maxDrawdown(prices)),
    minArgs: 1,
    maxArgs: 1,
    description: `The deepest fall of a price series from its running peak, as a fraction (0 or below), pandas' (x / x.cummax() - 1).min(); a price at or below 0 is #NUM! ${NOT_EXCEL}`,
    examples: ["MAXDRAWDOWN(B2:B1000)"],
  },
  {
    name: "CAGR",
    handler: seriesHandler([NO_ANNUALISING], (prices, [perYear = NO_ANNUALISING]) => compoundGrowth(prices, perYear)),
    minArgs: 1,
    maxArgs: 2,
    description: `The compound growth rate per year of a price series, (last / first) ^ (periods_per_year / (n − 1)) − 1, periods_per_year the prices per year (default 1); a price at or below 0 #NUM!, one price #DIV/0! ${NOT_EXCEL}`,
    examples: ["CAGR(B2:B1000, 252)", "CAGR(B2:B11)"],
  },
  {
    name: "VOLATILITY",
    handler: seriesHandler([NO_ANNUALISING], (returns, [perYear = NO_ANNUALISING]) => volatility(returns, perYear)),
    minArgs: 1,
    maxArgs: 2,
    description: `The sample standard deviation of a return series (ddof 1), annualised: ${PER_YEAR}; fewer than two returns #DIV/0! ${NOT_EXCEL}`,
    examples: ["VOLATILITY(C2:C1000, 252)"],
  },
  {
    name: "SHARPE",
    handler: seriesHandler([0, NO_ANNUALISING], (returns, [riskFree = 0, perYear = NO_ANNUALISING]) => sharpeRatio(returns, riskFree, perYear)),
    minArgs: 1,
    maxArgs: 3,
    description: `The Sharpe ratio of a return series, mean(r − risk_free) / stdev(r − risk_free) with ddof 1, risk_free per period (default 0); ${PER_YEAR}; no spread #DIV/0! ${NOT_EXCEL}`,
    examples: ["SHARPE(C2:C1000, 0.0001, 252)", "SHARPE(C2:C61, 0, 12)"],
  },
  {
    name: "SORTINO",
    handler: seriesHandler([0, NO_ANNUALISING], (returns, [target = 0, perYear = NO_ANNUALISING]) => sortinoRatio(returns, target, perYear)),
    minArgs: 1,
    maxArgs: 3,
    description: `The Sortino ratio of a return series, mean(r − target) / √mean(min(r − target, 0)²), target per period (default 0); ${PER_YEAR}; no return below target #DIV/0! ${NOT_EXCEL}`,
    examples: ["SORTINO(C2:C1000, 0, 252)"],
  },
  {
    name: "VAR.HIST",
    handler: seriesHandler([DEFAULT_CONFIDENCE], (returns, [confidence = DEFAULT_CONFIDENCE]) => historicalVar(returns, confidence)),
    minArgs: 1,
    maxArgs: 2,
    description: `Historical value at risk of a return series: numpy's quantile(r, 1 − confidence, "linear"), a loss as a negative return; ${CONFIDENCE} ${NOT_EXCEL}`,
    examples: ["VAR.HIST(C2:C1000, 0.95)"],
  },
  {
    name: "VAR.PARAM",
    handler: seriesHandler([DEFAULT_CONFIDENCE], (returns, [confidence = DEFAULT_CONFIDENCE]) => parametricVar(returns, confidence)),
    minArgs: 1,
    maxArgs: 2,
    description: `Parametric (normal) value at risk of a return series: mean + stdev × NORM.S.INV(1 − confidence), below 0.5 taken as mean − stdev × NORM.S.INV(confidence) so a small confidence keeps its digits, stdev with ddof 1, a loss as a negative return; ${CONFIDENCE} ${NOT_EXCEL}`,
    examples: ["VAR.PARAM(C2:C1000, 0.99)"],
  },
  {
    name: "CVAR",
    handler: cvarHandler,
    minArgs: 1,
    maxArgs: 3,
    description: `Conditional value at risk (expected shortfall) of a return series: method "historical" (default, the mean of the returns at or below VAR.HIST) or "parametric" (the normal fit's mean below VAR.PARAM); ${CONFIDENCE} ${NOT_EXCEL}`,
    examples: ["CVAR(C2:C1000, 0.95)", 'CVAR(C2:C1000, 0.99, "parametric")'],
  },
  {
    name: "CAPM.BETA",
    handler: betaHandler,
    minArgs: 2,
    maxArgs: 2,
    description: `The market beta of a return series against a benchmark's, covariance / benchmark variance (ddof 1); series of different lengths #N/A, a benchmark without spread #DIV/0! ${NOT_EXCEL}`,
    examples: ["CAPM.BETA(C2:C1000, D2:D1000)"],
  },
];

DEFINITIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Financial" }));
