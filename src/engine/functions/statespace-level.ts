/**
 * STATESPACE.LEVEL: not an Excel or Google Sheets function; statsmodels' UnobservedComponents local level (or,
 * with trend TRUE, local linear trend) fitted by maximum likelihood, read as ARIMA reads its series. The rules
 * live in statespace-level-math.ts.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { CellValue, FormulaValue } from "../types";
import { enoughPoints } from "./arima-args-math";
import { fitted, horizonArg, pointsArg, type Points } from "./arima";
import { forecastTable, summaryTable } from "./arima-table-math";
import { fitLevel, levelForecasts, levelNames, smoothedLevel, type LevelFit } from "./statespace-level-math";
import { booleanArg } from "./table-args";
import { wordArg } from "./wordArg";

const PARTS = ["level", "forecast", "summary"] as const;
type Part = (typeof PARTS)[number];

/** The states, then the known points a fit needs: the diffuse states' points and one per variance past them. */
const leastPoints = (trend: boolean): number => (trend ? 2 : 1) * 2 + 1;

/** Each point's smoothed level (and slope), laid out as the series: a row per point for a column, a column per point for a row. */
function levelCells(rows: readonly number[][], isRow: boolean): CellValue[][] {
  const columns = rows.map((states) => [...states]);
  return isRow ? (columns[0] ?? []).map((_, state) => columns.map((point) => point[state] ?? 0)) : columns;
}

function levelAnswer(fit: LevelFit, trend: boolean, part: Part, points: Points, horizon: number): FormulaValue {
  if (part === "level") return levelCells(smoothedLevel(trend, fit.params, fit.filtered), points.isRow);
  if (part === "forecast") return fitted(forecastTable(levelForecasts(trend, fit.params, fit.filtered, horizon)));
  const summary = { names: levelNames(trend), params: fit.params, covariance: fit.covariance, logLikelihood: fit.filtered.logLikelihood };
  return fitted(summaryTable({ ...summary, points: points.values.length, burn: trend ? 2 : 1 }));
}

// STATESPACE.LEVEL(values, [trend], [part], [horizon])
const levelHandler: FunctionHandler = (args, context) => {
  const points = pointsArg(args, context);
  if (isSpreadsheetErrorValue(points)) return points;
  const trend = booleanArg(args, context, 1, false);
  if (isSpreadsheetErrorValue(trend)) return trend;
  const part = wordArg(args, context, 2, PARTS, "level");
  if (isSpreadsheetErrorValue(part)) return part;
  const horizon = horizonArg(args, context, 3);
  if (isSpreadsheetErrorValue(horizon)) return horizon;
  const short = enoughPoints(points.values, leastPoints(trend), points.count);
  if (short) return short;
  const fit = fitLevel(trend, points.values);
  return isSpreadsheetErrorValue(fit) ? fit : levelAnswer(fit, trend, part, points, horizon);
};

functionRegistry.register({
  name: "STATESPACE.LEVEL",
  handler: levelHandler,
  minArgs: 1,
  maxArgs: 4,
  category: "Statistical",
  spills: true,
  description:
    'Fits a local level model (with trend TRUE, a local linear trend) by maximum likelihood, as statsmodels\' UnobservedComponents: part "level" (the default) spills the smoothed level (and slope) per point, filling missing points; "forecast" spills the next horizon points\' mean, standard error and 95% bounds; "summary" spills the variances with their standard errors and the log-likelihood (not an Excel function)',
  examples: ["STATESPACE.LEVEL(B2:B100)", 'STATESPACE.LEVEL(B2:B100, TRUE, "forecast", 6)'],
});
