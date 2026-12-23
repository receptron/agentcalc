// ARIMA.AUTO against auto.arima's stepwise search run with statsmodels, as tests/tools/generate_arima_auto_reference.py
// ran it: the same differencing, the same models visited in the same order, each criterion at or below statsmodels'
// tight optimum (a model the search does not choose may settle on a worse local optimum, still above the chosen
// model's), and the chosen model's forecast: ARIMA's for those orders, and statsmodels' where both reach one optimum.

import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { describeReference, isNumberList, pandasReference } from "./pandasReference.ts";

interface ReferenceVisit {
  orders: [number, number, number, number, boolean];
  criterion: number | null;
}

interface ArimaAutoCase {
  kind: string;
  values: number[];
  period: number;
  criterion: "aicc" | "aic" | "bic";
  horizon: number;
  d: number;
  seasonalD: number;
  visits: ReferenceVisit[];
  best: ReferenceVisit["orders"] | null;
  forecast: { mean: number[]; se: number[] } | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

const isOrders = (value: unknown): value is ReferenceVisit["orders"] =>
  Array.isArray(value) && value.length === 5 && value.slice(0, 4).every((order) => typeof order === "number") && typeof value[4] === "boolean";

const isVisit = (value: unknown): value is ReferenceVisit =>
  isRecord(value) && isOrders(value["orders"]) && (value["criterion"] === null || typeof value["criterion"] === "number");

const isForecast = (value: unknown): value is ArimaAutoCase["forecast"] =>
  value === null || (isRecord(value) && isNumberList(value["mean"]) && isNumberList(value["se"]));

const isArimaAutoCase = (value: unknown): value is ArimaAutoCase =>
  isRecord(value) &&
  typeof value["kind"] === "string" &&
  isNumberList(value["values"]) &&
  typeof value["period"] === "number" &&
  (value["criterion"] === "aicc" || value["criterion"] === "aic" || value["criterion"] === "bic") &&
  typeof value["horizon"] === "number" &&
  typeof value["d"] === "number" &&
  typeof value["seasonalD"] === "number" &&
  Array.isArray(value["visits"]) &&
  value["visits"].every(isVisit) &&
  (value["best"] === null || isOrders(value["best"])) &&
  isForecast(value["forecast"]);

// The engine's fit is pinned to the tight optimum, where the log-likelihood (and so each criterion) agrees to about
// this share.
const CRITERION_SHARE = 1e-6;
// Forecasts from parameters that agree only as closely as test_arima.ts holds fitted parameters, the optimum being flat.
const FORECAST_SHARE = 1e-3;
const CRITERION_COLUMN = { aic: 2, aicc: 3, bic: 4 } as const;
// Criteria recomputed from the displayed log-likelihood agree to rounding.
const EXACT_SHARE = 1e-12;

const atMost = (actual: CellValue | undefined, expected: number): boolean =>
  typeof actual === "number" && actual <= expected + CRITERION_SHARE * Math.max(1, Math.abs(expected));

// auto.arima ranks by AIC for this few points whatever criterion is asked for.
const AIC_ONLY_POINTS = 3;
const effectiveCriterion = (each: ArimaAutoCase): ArimaAutoCase["criterion"] => (each.values.length <= AIC_ONLY_POINTS ? "aic" : each.criterion);

const near = (actual: CellValue | undefined, expected: number, share: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= share * Math.max(1, Math.abs(expected));

/** forecast's arima.string for a visit's orders under the case's differencing. */
function labelOf(each: ArimaAutoCase, [p, q, sp, sq, constant]: ReferenceVisit["orders"]): string {
  const seasonal = each.period > 1 && sp + each.seasonalD + sq > 0 ? `(${sp},${each.seasonalD},${sq})[${each.period}]` : "";
  const undifferenced = each.d + each.seasonalD === 0;
  const suffix = constant ? (undifferenced ? " with non-zero mean" : " with drift") : undifferenced ? " with zero mean" : "";
  return `ARIMA(${p},${each.d},${q})${seasonal}${suffix}`;
}

const formula = (each: ArimaAutoCase, part: string): string =>
  `=ARIMA.AUTO(A1:A${each.values.length},${each.period},${each.horizon},"${each.criterion}","${part}")`;

/** ARIMA with a visit's orders and trend. */
function arimaFormula(each: ArimaAutoCase, [p, q, sp, sq, constant]: ReferenceVisit["orders"], part: string): string {
  const seasonal = each.period > 1 ? `{${sp},${each.seasonalD},${sq},${each.period}}` : "";
  const trend = !constant ? "n" : each.d + each.seasonalD === 0 ? "c" : "t";
  return `=ARIMA(A1:A${each.values.length},{${p},${each.d},${q}},${seasonal},${each.horizon},,,"${trend}","${part}")`;
}

const column = (each: ArimaAutoCase): number[][] => each.values.map((value) => [value]);

/** AIC, AICc and BIC from a row's log-likelihood, as statsmodels: k counts sigma2, n the points past the differencing. */
function criteriaOf(each: ArimaAutoCase, [p, q, sp, sq, constant]: ReferenceVisit["orders"], logLikelihood: number): number[] {
  const count = p + q + sp + sq + (constant ? 1 : 0) + 1;
  const effective = each.values.length - each.d - each.seasonalD * each.period;
  const aic = -2 * logLikelihood + 2 * count;
  const aicc = effective - count - 1 > 0 ? aic + (2 * count * (count + 1)) / (effective - count - 1) : Number.POSITIVE_INFINITY;
  return [aic, aicc, -2 * logLikelihood + count * Math.log(effective)];
}

/** Each row's criteria follow from its log-likelihood, so no column can be shifted on its own. */
function assertCriteria(each: ArimaAutoCase, rows: CellValue[][]): void {
  each.visits.forEach((visit, at) => {
    const row = rows[at] ?? [];
    if (typeof row[1] !== "number") return assert.deepEqual(row.slice(1), ["#NUM!", "#NUM!", "#NUM!", "#NUM!"]);
    criteriaOf(each, visit.orders, row[1]).forEach((value, column) =>
      assert.ok(Number.isFinite(value) ? near(row[column + 2], value, EXACT_SHARE) : row[column + 2] === "#NUM!", `${String(row[0])} column ${column}`),
    );
  });
}

/** The chosen row holds the least criterion, first among equals, and the summary names it, then is ARIMA's. */
function assertChosen(each: ArimaAutoCase, cells: CellValue[], chosenAt: number): void {
  const scores = cells.map((cell) => (typeof cell === "number" ? cell : Number.POSITIVE_INFINITY));
  assert.equal(scores.indexOf(Math.min(...scores)), chosenAt);
  if (each.best === null) return;
  const summary = spilledBeside(formula(each, "summary"), column(each));
  assert.deepEqual(summary[0]?.slice(0, 2), ["model", labelOf(each, each.best)]);
  assert.deepEqual(summary.slice(1), spilledBeside(arimaFormula(each, each.best, "summary"), column(each)));
}

const logLikelihoodOf = (table: CellValue[][]): CellValue | undefined => table.find((row) => row[0] === "Log Likelihood")?.[1];

/** A criterion at statsmodels' optimum or below. One that differs is ARIMA's own fit for those orders, at another
 *  optimum; where above, the model is also not chosen and scores above the chosen one. */
function assertReached(each: ArimaAutoCase, rows: CellValue[][], chosenAt: number): void {
  const cells = rows.map((row) => row[CRITERION_COLUMN[effectiveCriterion(each)]]);
  const chosen = cells[chosenAt];
  each.visits.forEach((visit, at) => {
    const [cell, label] = [cells[at], labelOf(each, visit.orders)];
    if (visit.criterion === null) return assert.equal(cell, "#NUM!", label);
    if (near(cell, visit.criterion, CRITERION_SHARE)) return;
    const own = logLikelihoodOf(spilledBeside(arimaFormula(each, visit.orders, "summary"), column(each)));
    assert.equal(rows[at]?.[1], own, `${label}: ARIMA's own fit`);
    if (atMost(cell, visit.criterion)) return;
    assert.ok(at !== chosenAt && typeof cell === "number" && typeof chosen === "number" && cell > chosen, `${label}: ${String(cell)} vs ${visit.criterion}`);
  });
}

/** The forecast is ARIMA's at the chosen orders, and statsmodels' where both reach one optimum. */
function assertForecast(each: ArimaAutoCase, chosenCell: CellValue | undefined, chosenAt: number): void {
  if (each.forecast === null || each.best === null) return;
  const forecast = spilledBeside(formula(each, "forecast"), column(each));
  assert.deepEqual(forecast, spilledBeside(arimaFormula(each, each.best, "forecast"), column(each)));
  if (!near(chosenCell, each.visits[chosenAt]?.criterion ?? Number.NaN, CRITERION_SHARE)) return;
  each.forecast.mean.forEach((mean, at) => assert.ok(near(forecast[at + 1]?.[0], mean, FORECAST_SHARE), `mean ${at}`));
  each.forecast.se.forEach((se, at) => assert.ok(near(forecast[at + 1]?.[1], se, FORECAST_SHARE), `se ${at}`));
}

describeReference(
  "ARIMA.AUTO against auto.arima's search over statsmodels' ARIMA",
  pandasReference("arima-auto-reference.json", isArimaAutoCase),
  (each) => `${each.kind}, ${each.values.length} points, period ${each.period}, ${each.criterion}`,
  (each) => {
    const rows = spilledBeside(formula(each, "models"), column(each)).slice(1);
    assert.deepEqual(
      rows.map((row) => row[0]),
      each.visits.map((visit) => labelOf(each, visit.orders)),
    );
    const chosenLabel = each.best === null ? null : labelOf(each, each.best);
    const chosenAt = rows.findIndex((row) => row[0] === chosenLabel);
    assertCriteria(each, rows);
    assertReached(each, rows, chosenAt);
    if (each.best === null) return;
    const cells = rows.map((row) => row[CRITERION_COLUMN[effectiveCriterion(each)]]);
    assertChosen(each, cells, chosenAt);
    assertForecast(each, cells[chosenAt], chosenAt);
  },
);
