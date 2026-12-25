/**
 * VECTOR.AUTOREG, COINT.TEST and JOHANSEN.TEST: not Excel or Google Sheets functions; statsmodels' `VAR(data).fit`,
 * `coint` and `coint_johansen`. Data is one column per series and a row per point; a blank or text inside it
 * is #VALUE!, as GRANGER.TEST reads a series. The rules live in vector-autoreg-math.ts and
 * cointegration-math.ts. VECTOR.AUTOREG is statsmodels' VAR, renamed since VAR is Excel's variance.
 */

import { functionRegistry, requiredArg, toNumber, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import { holdsNumber } from "../numericCoercion";
import type { CellValue, FormulaValue } from "../types";
import { ADF_AUTOLAGS, ADF_REGRESSIONS } from "./adf-math";
import { fitted, horizonArg } from "./arima";
import { engleGranger, johansen, type JohansenRow } from "./cointegration-math";
import { MOST_JOHANSEN_SERIES, type DetOrder } from "./johansen-critical-math";
import { LEAST_SERIES, MOST_SERIES } from "./mackinnon-cointegration-math";
import type { Matrix } from "./matrix-math";
import { booleanArg, isLeftOut, numberArg, cellGridUnlessOversized, type Read } from "./table-args";
import { blockRow, blockWithout, isSparse, storedNumberTableRefusal, type CellBlock } from "./cellBlock";
import { seriesArg } from "./time-series";
import {
  coefficientTests,
  fitVar,
  LAG_CRITERIA,
  orthogonalResponses,
  regressorNames,
  selectedLags,
  VAR_TRENDS,
  varForecasts,
  type LagCriterion,
  type VarFit,
  type VarTrend,
} from "./vector-autoreg-math";
import { wordArg } from "./wordArg";

const VAR_PARTS = ["coefficients", "forecast", "irf"] as const;
type VarPart = (typeof VAR_PARTS)[number];
const DEFAULT_LAGS = 1;
const DET_ORDERS: readonly DetOrder[] = [-1, 0, 1];
const COEFFICIENT_HEADER = ["coefficient", "std. error", "t-stat", "prob"];
const JOHANSEN_HEADER = ["rank", "eigenvalue", "trace", "trace 90%", "trace 95%", "trace 99%", "max-eigen", "max-eigen 90%", "max-eigen 95%", "max-eigen 99%"];

/** A table of numbers, a row per point; an error cell is itself, a blank or text #VALUE!. */
const numberBlock = (block: CellBlock): Read<Matrix> => (isSparse(block) ? storedNumberTableRefusal(block, holdsNumber) : numberRows(block));

/** A table of numbers, a row per point; an error cell is itself, a blank or text #VALUE!. */
function numberRows(cells: readonly (readonly CellValue[])[]): Read<Matrix> {
  const error = cells.flat().find(isSpreadsheetErrorValue);
  if (error && isSpreadsheetErrorValue(error)) return error;
  return cells.every((row) => row.every(holdsNumber)) ? cells.map((row) => row.map(toNumber)) : VALUE_ERROR;
}

/** The data at 0 and its series' names: the first row when has_header (at `headerAt`) is TRUE, else y1, y2, …. */
function namedData(args: string[], context: FunctionContext, headerAt: number): Read<{ data: Matrix; names: string[] }> {
  const grid = cellGridUnlessOversized(args, context, 0);
  const hasHeader = booleanArg(args, context, headerAt, false);
  if (isSpreadsheetErrorValue(hasHeader)) return hasHeader;
  const data = numberBlock(blockWithout(grid, hasHeader ? 1 : 0, 0));
  if (isSpreadsheetErrorValue(data)) return data;
  const names = blockRow(grid, 0).map((cell, i) => (hasHeader ? String(cell) : `y${i + 1}`));
  return { data, names };
}

/** A whole number of at least `least` at `at` (`fallback` when left out); otherwise #NUM!. */
function wholeArg(args: string[], context: FunctionContext, at: number, least: number, fallback?: number): Read<number> {
  if (fallback !== undefined && isLeftOut(args, at)) return fallback;
  const value = numberArg(args, context, at);
  if (isSpreadsheetErrorValue(value)) return value;
  return Number.isInteger(value) && value >= least ? value : NUM_ERROR;
}

/** VECTOR.AUTOREG's lags: a whole number from 0, or "aic"/"bic" to choose it (1 when left out). */
function lagsArg(args: string[], context: FunctionContext): Read<number | LagCriterion> {
  if (isLeftOut(args, 1)) return DEFAULT_LAGS;
  const value = context.evaluateFormula(requiredArg(context, args, 1));
  if (isSpreadsheetErrorValue(value)) return value;
  if (typeof value === "string") return wordArg(args, context, 1, LAG_CRITERIA, "aic");
  return wholeArg(args, context, 1, 0);
}

/** The coefficient table: per equation its header, then a row per regressor. */
function coefficientTable(fit: VarFit, names: readonly string[]): CellValue[][] {
  const regressors = regressorNames(names, fit.lags, fit.trend);
  const tests = coefficientTests(fit, names.length);
  return names.flatMap((name, e) => [
    [name, ...COEFFICIENT_HEADER],
    ...regressors.map((regressor, r) => {
      const test = tests[e]?.[r];
      return [regressor, fit.coefficients[e]?.[r] ?? 0, test?.error ?? NUM_ERROR, test?.t ?? NUM_ERROR, test?.p ?? NUM_ERROR];
    }),
  ]);
}

/** The impulse responses: a row per period, a column per impulse → response pair, impulse-major. */
function responseTable(responses: Matrix[], names: readonly string[]): CellValue[][] {
  const header = ["period", ...names.flatMap((impulse) => names.map((response) => `${impulse} -> ${response}`))];
  return [header, ...responses.map((step, period) => [period, ...names.flatMap((_, impulse) => names.map((__, response) => step[response]?.[impulse] ?? 0))])];
}

/** The answer for the part asked. */
function varAnswer(fit: VarFit, data: Matrix, names: readonly string[], part: VarPart, horizon: number): FormulaValue {
  if (part === "coefficients") return fitted(coefficientTable(fit, names));
  if (part === "forecast") return fitted([[...names], ...varForecasts(fit, data, horizon)]);
  const responses = orthogonalResponses(fit, names.length, horizon);
  return isSpreadsheetErrorValue(responses) ? responses : fitted(responseTable(responses, names));
}

interface VarArgs {
  asked: number | LagCriterion;
  trend: VarTrend;
  horizon: number;
  part: VarPart;
}

/** VECTOR.AUTOREG's arguments after the data, each read only once those before it have no error. */
function varArgs(args: string[], context: FunctionContext): Read<VarArgs> {
  const asked = lagsArg(args, context);
  if (isSpreadsheetErrorValue(asked)) return asked;
  const trend = wordArg(args, context, 2, VAR_TRENDS, "c");
  if (isSpreadsheetErrorValue(trend)) return trend;
  const horizon = horizonArg(args, context, 3);
  if (isSpreadsheetErrorValue(horizon)) return horizon;
  const part = wordArg(args, context, 4, VAR_PARTS, "coefficients");
  return isSpreadsheetErrorValue(part) ? part : { asked, trend, horizon, part };
}

// VECTOR.AUTOREG(data, [lags], [trend], [horizon], [part], [has_header])
const varHandler: FunctionHandler = (args, context) => {
  const named = namedData(args, context, 5);
  if (isSpreadsheetErrorValue(named)) return named;
  if (named.names.length < 2) return VALUE_ERROR;
  const read = varArgs(args, context);
  if (isSpreadsheetErrorValue(read)) return read;
  const lags = typeof read.asked === "number" ? read.asked : selectedLags(named.data, read.asked, null);
  if (isSpreadsheetErrorValue(lags)) return lags;
  const fit = fitVar(named.data, lags, read.trend);
  return isSpreadsheetErrorValue(fit) ? fit : varAnswer(fit, named.data, named.names, read.part, read.horizon);
};

/** COINT.TEST's x as one column per regressor, a row per point (a single row read along y when y is a row). */
function regressorColumns(args: string[], context: FunctionContext, points: number, yIsRow: boolean): Read<Matrix> {
  const rows = numberBlock(cellGridUnlessOversized(args, context, 1));
  if (isSpreadsheetErrorValue(rows)) return rows;
  const byPoint = yIsRow && rows.length === 1 ? (rows[0] ?? []).map((value) => [value]) : rows;
  if (byPoint.length !== points) return NA_ERROR;
  const width = byPoint[0]?.length ?? 0;
  if (width + 1 < LEAST_SERIES || width + 1 > MOST_SERIES) return NUM_ERROR;
  return Array.from({ length: width }, (_, j) => byPoint.map((row) => row[j] ?? 0));
}

// COINT.TEST(y, x, [trend], [maxlag], [autolag])
const cointHandler: FunctionHandler = (args, context) => {
  const y = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(y)) return y;
  const x = regressorColumns(args, context, y.values.length, y.isRow);
  if (isSpreadsheetErrorValue(x)) return x;
  const trend = wordArg(args, context, 2, ADF_REGRESSIONS, "c");
  if (isSpreadsheetErrorValue(trend)) return trend;
  const maxlag = isLeftOut(args, 3) ? null : numberArg(args, context, 3);
  if (isSpreadsheetErrorValue(maxlag)) return maxlag;
  const autolag = wordArg(args, context, 4, ADF_AUTOLAGS, "aic");
  if (isSpreadsheetErrorValue(autolag)) return autolag;
  return engleGranger(y.values, x, trend, maxlag, autolag);
};

/** JOHANSEN.TEST's table: a header, then a row per rank. */
const johansenTable = (rows: readonly JohansenRow[]): CellValue[][] => [
  JOHANSEN_HEADER,
  ...rows.map((row, rank) => [rank, row.eigenvalue, row.trace, ...row.traceCritical, row.maxEigen, ...row.maxEigenCritical]),
];

// JOHANSEN.TEST(data, det_order, k_ar_diff)
const johansenHandler: FunctionHandler = (args, context) => {
  const data = numberBlock(cellGridUnlessOversized(args, context, 0));
  if (isSpreadsheetErrorValue(data)) return data;
  const order = numberArg(args, context, 1);
  if (isSpreadsheetErrorValue(order)) return order;
  const detOrder = DET_ORDERS.find((candidate) => candidate === order);
  const lags = wholeArg(args, context, 2, 0);
  if (isSpreadsheetErrorValue(lags)) return lags;
  const series = data[0]?.length ?? 0;
  if (detOrder === undefined || series > MOST_JOHANSEN_SERIES) return NUM_ERROR;
  const rows = johansen(data, detOrder, lags);
  return isSpreadsheetErrorValue(rows) ? rows : fitted(johansenTable(rows));
};

functionRegistry.register({
  name: "VECTOR.AUTOREG",
  handler: varHandler,
  minArgs: 1,
  maxArgs: 6,
  category: "Statistical",
  spills: true,
  description:
    'Fits a vector autoregression by least squares, as statsmodels\' VAR(data).fit(lags, trend=…): data one column per series; lags a whole number (1 when left out) or "aic"/"bic" to choose it as fit(ic=…); trend "c" (the default), "n", "ct" or "ctt"; part "coefficients" (the default) a block per equation with each coefficient, standard error, t and p, "forecast" the next horizon rows, "irf" the orthogonalised impulse responses for periods 0 to horizon; names from the first row when has_header is TRUE; spills (not an Excel function)',
  examples: ["VECTOR.AUTOREG(B2:C100)", 'VECTOR.AUTOREG(B2:D100, "aic", , 8, "forecast")'],
});

functionRegistry.register({
  name: "COINT.TEST",
  handler: cointHandler,
  minArgs: 2,
  maxArgs: 5,
  category: "Statistical",
  spills: true,
  description:
    'Returns the Engle-Granger cointegration test of y on one to five x columns: statistic, p-value and the 1%, 5% and 10% critical values, with trend "c" (the default), "ct", "ctt" or "n" (no critical values, #N/A) and autolag "aic" (the default), "bic", "t-stat" or "none", as statsmodels\' coint; y and x of different lengths are #N/A; spills (not an Excel function)',
  examples: ["COINT.TEST(B2:B200, C2:C200)", 'COINT.TEST(B2:B200, C2:D200, "ct", 4, "none")'],
});

functionRegistry.register({
  name: "JOHANSEN.TEST",
  handler: johansenHandler,
  minArgs: 3,
  maxArgs: 3,
  category: "Statistical",
  spills: true,
  description:
    "Returns Johansen's cointegration rank test of up to 12 series, as statsmodels' coint_johansen(data, det_order, k_ar_diff): a row per rank with the eigenvalue, the trace statistic and its 90%, 95% and 99% critical values, and the maximum-eigenvalue statistic and its critical values; det_order -1 (none), 0 (a constant) or 1 (a constant and a trend); spills (not an Excel function)",
  examples: ["JOHANSEN.TEST(B2:D200, 0, 1)"],
});
