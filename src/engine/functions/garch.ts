/**
 * GARCH: not an Excel or Google Sheets function; arch's arch_model(returns, mean="Constant", vol="GARCH", p, q,
 * dist).fit() with its summary, conditional volatility and analytic variance forecasts. The rules live in
 * garch-math.ts and garch-fit-math.ts.
 */

import { functionRegistry, toNumber, type FunctionContext, type FunctionHandler } from "../registry";
import { holdsNumber } from "../numericCoercion";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellValue, FormulaValue } from "../types";
import { fitted, horizonArg } from "./arima";
import { parameterRow } from "./arima-table-math";
import { fitGarch, type GarchFit } from "./garch-fit-math";
import { garchData, garchForecasts, garchVariances, GARCH_DISTRIBUTIONS, type GarchData, type GarchSpec } from "./garch-math";
import { cellLineArg } from "./series-fill";
import { optionalNumberArg, type Read } from "./table-args";
import { alongSeries } from "./time-series";
import { wordArg } from "./wordArg";

const PARTS = ["summary", "volatility", "forecast"] as const;
type Part = (typeof PARTS)[number];
// The fewest and most returns a fit is tried on (the most as ARIMA's, which bounds the search with the
// orders), and the largest p and q.
const LEAST_POINTS = 20;
const MOST_POINTS = 10_000;
const MOST_ORDER = 10;
const HEADER = ["", "coef", "std err", "t", "P>|t|", "[0.025", "0.975]"];
const FORECAST_HEADER = ["horizon", "variance"];

/** The returns as a line of numbers; an error cell is itself, a blank or text #VALUE!, too few or too many points #NUM!. */
function returnsArg(args: string[], context: FunctionContext): Read<{ values: number[]; isRow: boolean }> {
  const line = cellLineArg(args, context, 0);
  if (isSpreadsheetErrorValue(line)) return line;
  const error = line.cells.find(isSpreadsheetErrorValue);
  if (error !== undefined && isSpreadsheetErrorValue(error)) return error;
  if (!line.cells.every(holdsNumber)) return VALUE_ERROR;
  const count = line.cells.length;
  return count < LEAST_POINTS || count > MOST_POINTS ? NUM_ERROR : { values: line.cells.map(toNumber), isRow: line.isRow };
}

/** A whole order from `least` to MOST_ORDER, `fallback` when left out; otherwise #NUM!. */
function orderArg(args: string[], context: FunctionContext, at: number, least: number): Read<number> {
  const value = optionalNumberArg(args, context, at, 1);
  if (isSpreadsheetErrorValue(value)) return value;
  return Number.isInteger(value) && value >= least && value <= MOST_ORDER ? value : NUM_ERROR;
}

const names = (spec: GarchSpec): string[] => [
  "mu",
  "omega",
  ...Array.from({ length: spec.p }, (_, i) => `alpha[${i + 1}]`),
  ...Array.from({ length: spec.q }, (_, j) => `beta[${j + 1}]`),
  ...(spec.distribution === "t" ? ["nu"] : []),
];

/** The parameter table, then the log-likelihood, arch's AIC and BIC, the points and α + β's persistence. */
function summaryTable(spec: GarchSpec, fit: GarchFit, points: number): CellValue[][] {
  const count = fit.params.length;
  const deviance = -2 * fit.logLikelihood;
  const persistence = fit.params.slice(2, 2 + spec.p + spec.q).reduce((sum, value) => sum + value, 0);
  const rows = names(spec).map((name, i) => parameterRow(name, fit.params[i] ?? 0, fit.covariance?.[i]?.[i] ?? null));
  const padding = HEADER.slice(2).map(() => "");
  const criteria: CellValue[][] = [
    ["Log-Likelihood", fit.logLikelihood],
    ["AIC", deviance + 2 * count],
    ["BIC", deviance + count * Math.log(points)],
    ["No. Observations", points],
    ["persistence", persistence],
  ];
  return [HEADER, ...rows, ...criteria.map((row) => row.concat(padding))];
}

function garchAnswer(spec: GarchSpec, data: GarchData, part: Part, horizon: number, isRow: boolean): FormulaValue {
  const fit = fitGarch(spec, data);
  if (isSpreadsheetErrorValue(fit)) return fit;
  if (part === "volatility") return alongSeries({ values: [], isRow }, garchVariances(spec, data, fit.params).map(Math.sqrt));
  if (part === "forecast") return fitted([FORECAST_HEADER, ...garchForecasts(spec, data, fit.params, horizon).map((variance, step) => [step + 1, variance])]);
  return fitted(summaryTable(spec, fit, data.returns.length));
}

// GARCH(returns, [p], [q], [dist], [horizon], [part])
const garchHandler: FunctionHandler = (args, context) => {
  const returns = returnsArg(args, context);
  if (isSpreadsheetErrorValue(returns)) return returns;
  const p = orderArg(args, context, 1, 1);
  if (isSpreadsheetErrorValue(p)) return p;
  const q = orderArg(args, context, 2, 0);
  if (isSpreadsheetErrorValue(q)) return q;
  const distribution = wordArg(args, context, 3, GARCH_DISTRIBUTIONS, "normal");
  if (isSpreadsheetErrorValue(distribution)) return distribution;
  const horizon = horizonArg(args, context, 4);
  if (isSpreadsheetErrorValue(horizon)) return horizon;
  const part = wordArg(args, context, 5, PARTS, "summary");
  if (isSpreadsheetErrorValue(part)) return part;
  return garchAnswer({ p, q, distribution }, garchData(returns.values), part, horizon, returns.isRow);
};

functionRegistry.register({
  name: "GARCH",
  handler: garchHandler,
  minArgs: 1,
  maxArgs: 6,
  category: "Statistical",
  spills: true,
  description:
    'Fits GARCH(p, q) with a constant mean by maximum likelihood, as the arch package\'s arch_model(returns, mean="Constant", vol="GARCH", p, q, dist).fit(): returns one row or column of 20 to 10,000 numbers, best in percent (arch\'s rescaling advice is not applied); p (1 when left out) and q (1) whole numbers up to 10; dist "normal" (the default) or "t"; part "summary" (the default) spills mu, omega, alpha, beta (and nu) with robust standard errors, t, p and 95% interval, then the log-likelihood, AIC, BIC, the number of points and the persistence (alpha + beta); "volatility" the conditional standard deviation of each point; "forecast" the variance 1 to horizon steps ahead (not an Excel function)',
  examples: ["GARCH(B2:B1000)", 'GARCH(B2:B1000, 1, 1, "t", 10, "forecast")'],
});
