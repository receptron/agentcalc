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

const atMost = (actual: CellValue | undefined, expected: number): boolean =>
  typeof actual === "number" && actual <= expected + CRITERION_SHARE * Math.max(1, Math.abs(expected));

const near = (actual: CellValue | undefined, expected: number, share: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= share * Math.max(1, Math.abs(expected));

/** auto.arima's label for a visit's orders under the case's differencing. */
function labelOf(each: ArimaAutoCase, [p, q, sp, sq, constant]: ReferenceVisit["orders"]): string {
  const seasonal = each.period > 1 ? `(${sp},${each.seasonalD},${sq})[${each.period}]` : "";
  const suffix = !constant ? "" : each.d + each.seasonalD === 0 ? " with non-zero mean" : " with drift";
  return `ARIMA(${p},${each.d},${q})${seasonal}${suffix}`;
}

const formula = (each: ArimaAutoCase, part: string): string =>
  `=ARIMA.AUTO(A1:A${each.values.length},${each.period},${each.horizon},"${each.criterion}","${part}")`;

/** ARIMA with the chosen model's orders and trend: ARIMA.AUTO answers the forecast ARIMA answers for it. */
function arimaFormula(each: ArimaAutoCase, [p, q, sp, sq, constant]: ReferenceVisit["orders"]): string {
  const seasonal = each.period > 1 ? `{${sp},${each.seasonalD},${sq},${each.period}}` : "";
  const trend = !constant ? "n" : each.d + each.seasonalD === 0 ? "c" : "t";
  return `=ARIMA(A1:A${each.values.length},{${p},${each.d},${q}},${seasonal},${each.horizon},,,"${trend}","forecast")`;
}

const column = (each: ArimaAutoCase): number[][] => each.values.map((value) => [value]);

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
    const cells = rows.map((row) => row[CRITERION_COLUMN[each.criterion]]);
    const chosenLabel = each.best === null ? null : labelOf(each, each.best);
    const chosenAt = rows.findIndex((row) => row[0] === chosenLabel);
    const chosen = cells[chosenAt];
    const chosenReference = each.visits[chosenAt]?.criterion ?? Number.NaN;
    each.visits.forEach((visit, at) => {
      const [cell, label] = [cells[at], labelOf(each, visit.orders)];
      if (visit.criterion === null) return assert.equal(cell, "#NUM!", label);
      const aboveChosen = at !== chosenAt && typeof cell === "number" && typeof chosen === "number" && cell > chosen;
      assert.ok(atMost(cell, visit.criterion) || aboveChosen, `${label}: ${String(cell)} vs ${visit.criterion}`);
    });
    if (each.forecast === null || each.best === null) return;
    const forecast = spilledBeside(formula(each, "forecast"), column(each));
    assert.deepEqual(forecast, spilledBeside(arimaFormula(each, each.best), column(each)));
    if (!near(chosen, chosenReference, CRITERION_SHARE)) return;
    each.forecast.mean.forEach((mean, at) => assert.ok(near(forecast[at + 1]?.[0], mean, FORECAST_SHARE), `mean ${at}`));
    each.forecast.se.forEach((se, at) => assert.ok(near(forecast[at + 1]?.[1], se, FORECAST_SHARE), `se ${at}`));
  },
);
