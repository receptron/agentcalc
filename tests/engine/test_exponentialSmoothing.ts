// ETS, HOLTWINTERS and THETA, which Excel and Google Sheets do not have, checked against statsmodels 0.15.0
// (fixtures/exponential-smoothing-reference.json, from tests/tools/generate_exponential_smoothing_reference.py).
// Everything that runs without the optimiser is pinned tightly at statsmodels' own parameters: the start, the
// log-likelihood or SSE, the fitted values, the criteria, the forecasts and their bounds (the simulated ones for the
// fixture's seed) and numpy's legacy normal draws. The fits are pinned through their objective: never worse than
// statsmodels' answer, and where the engine reaches the tight optimum, its parameters and forecasts match that one's.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { etsForecastTable, etsCriteria } from "../../src/engine/functions/ets-forecast-math.ts";
import { fitEts } from "../../src/engine/functions/ets-fit-math.ts";
import { etsLogLikelihood, etsNames, etsParams, etsPath, etsSpecOf, etsStart, type EtsSpec } from "../../src/engine/functions/ets-model-math.ts";
import { fitHoltWinters, hwCriteria, hwSummaryTable, reportedParams } from "../../src/engine/functions/holt-winters-fit-math.ts";
import { hwPath, hwSpecOf, hwSse, type HwSpec } from "../../src/engine/functions/holt-winters-math.ts";
import { legacyNormals } from "../../src/engine/functions/legacy-normal-math.ts";
import { fitTheta, isSeasonal, thetaForecasts, type ThetaMethod, type ThetaParts } from "../../src/engine/functions/theta-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { isObject } from "./referenceTableCase.ts";
import { referenceCases } from "./referenceFixture.ts";

// Arithmetic in another order than statsmodels' (its Cython loops, numpy's sums) leaves rounding of this size.
const TIGHT = 1e-9;
// The objective may sit this share worse than statsmodels' answer (rounding) ...
const OBJECTIVE_SLACK = 1e-10;
// ... and where it is within this share of the tight optimum, both searches found the same optimum ...
const SAME_OPTIMUM = 1e-7;
// ... whose smoothing parameters and forecasts then agree to this share of max(1, |value|): the objective is flat
// near its optimum, so the two searches stop at points this far apart.
const OPTIMUM_TOLERANCE = 5e-3;
// Theta's α against the tight scalar optimum, and σ² against SARIMAX's tight refit (both searches stop short of it).
const ALPHA_TOLERANCE = 1e-6;
const VARIANCE_TOLERANCE = 1e-3;
// Theta's forecasts and bounds from the engine's own fit against statsmodels' (its α and σ² stop short).
const THETA_TOLERANCE = 2e-3;

interface EtsCase {
  kind: "ets";
  y: number[];
  model: string;
  period: number;
  horizon: number;
  seed: number;
  names: string[];
  start: number[];
  params: number[];
  internal: number[];
  llf: number;
  criteria: number[];
  fitted: number[];
  forecast: (number | null)[][];
  tightInternal: number[];
  tightLlf: number;
  tightForecast: (number | null)[][];
}

interface HwCase {
  kind: "hw";
  y: number[];
  model: string;
  period: number;
  horizon: number;
  names: string[];
  formatted: number[];
  params: number[];
  sse: number;
  paramsSse: number;
  criteria: number[];
  fitted: number[];
  forecast: number[];
  tightParams: number[];
  tightSse: number;
  tightForecast: number[];
}

interface ThetaCase {
  kind: "theta";
  y: number[];
  period: number | null;
  horizon: number;
  theta: number;
  seasonal: boolean;
  method: string;
  b0: number;
  alpha: number;
  sigma2: number;
  oneStep: number;
  seasonalFactors: number[];
  forecast: number[];
  lower: number[];
  upper: number[];
  tightAlpha: number;
  tightSigma2: number;
}

interface NormalsCase {
  kind: "normals";
  seed: number;
  values: number[];
}

const field = (value: object, name: string): unknown => Reflect.get(value, name);
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((cell) => typeof cell === "number");
const isTable = (value: unknown): value is (number | null)[][] =>
  Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((cell) => cell === null || typeof cell === "number"));
const hasNumbers = (value: object, names: readonly string[]): boolean => names.every((name) => isNumbers(field(value, name)));
const hasKind = (value: unknown, kind: string): value is object => isObject(value) && field(value, "kind") === kind;

const isEtsCase = (value: unknown): value is EtsCase =>
  hasKind(value, "ets") &&
  typeof field(value, "model") === "string" &&
  isTable(field(value, "forecast")) &&
  isTable(field(value, "tightForecast")) &&
  hasNumbers(value, ["y", "start", "params", "internal", "criteria", "fitted", "tightInternal"]);
const isHwCase = (value: unknown): value is HwCase =>
  hasKind(value, "hw") &&
  typeof field(value, "model") === "string" &&
  hasNumbers(value, ["y", "formatted", "params", "criteria", "fitted", "forecast", "tightParams", "tightForecast"]);
const isThetaCase = (value: unknown): value is ThetaCase =>
  hasKind(value, "theta") && typeof field(value, "seasonal") === "boolean" && hasNumbers(value, ["y", "seasonalFactors", "forecast", "lower", "upper"]);
const isNormalsCase = (value: unknown): value is NormalsCase => hasKind(value, "normals") && isNumbers(field(value, "values"));

const allCases = referenceCases(
  "exponential-smoothing-reference.json",
  (value: unknown): value is EtsCase | HwCase | ThetaCase | NormalsCase => isEtsCase(value) || isHwCase(value) || isThetaCase(value) || isNormalsCase(value),
);
const etsCases = allCases.filter(isEtsCase);
const hwCases = allCases.filter(isHwCase);
const thetaCases = allCases.filter(isThetaCase);

const near = (actual: number, expected: number, tolerance: number): boolean => Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected));
const allNear = (actual: readonly number[], expected: readonly number[], tolerance: number): boolean =>
  actual.length === expected.length && actual.every((value, i) => near(value, expected[i] ?? Number.NaN, tolerance));
/** A spilled cell against statsmodels' number, its NaN (null) as #NUM!. */
const cellNear = (cell: CellValue | undefined, expected: number | null, tolerance: number): boolean =>
  expected === null ? isSpreadsheetErrorValue(cell) : typeof cell === "number" && near(cell, expected, tolerance);
const tableNear = (table: CellValue[][], expected: (number | null)[][], tolerance: number): boolean =>
  table.length === expected.length + 1 && expected.every((row, i) => row.every((value, j) => cellNear(table[i + 1]?.[j], value, tolerance)));

function etsSpec(reference: EtsCase): EtsSpec {
  const spec = etsSpecOf(reference.model, reference.period);
  if (isSpreadsheetErrorValue(spec)) throw new Error(`no model ${reference.model}`);
  return spec;
}

function hwSpec(reference: HwCase): HwSpec {
  const spec = hwSpecOf(reference.model, reference.period);
  if (isSpreadsheetErrorValue(spec)) throw new Error(`no model ${reference.model}`);
  return spec;
}

const etsTable = (reference: EtsCase, internal: readonly number[]): CellValue[][] =>
  etsForecastTable({
    spec: etsSpec(reference),
    internal,
    path: etsPath(etsSpec(reference), internal, reference.y),
    values: reference.y,
    horizon: reference.horizon,
    seed: reference.seed,
  });

describe("ETS at statsmodels' parameters", () => {
  etsCases.forEach((reference) => {
    it(`${reference.model}: start, log-likelihood, fitted values and criteria`, () => {
      const spec = etsSpec(reference);
      const start = etsStart(spec, reference.y);
      assert.ok(!isSpreadsheetErrorValue(start) && allNear(start.internal, reference.start, TIGHT), "start");
      const path = etsPath(spec, reference.internal, reference.y);
      assert.ok(near(etsLogLikelihood(spec, path.fitted, reference.y), reference.llf, TIGHT), "log-likelihood");
      assert.ok(allNear(path.fitted, reference.fitted, TIGHT), "fitted");
      assert.deepEqual(etsNames(spec), reference.names);
      assert.ok(allNear(etsParams(spec, reference.internal), reference.params, TIGHT), "params");
      const criteria = etsCriteria(reference.llf, reference.names.length, reference.y.length).map(([, value]) =>
        typeof value === "number" ? value : Number.NaN,
      );
      assert.ok(allNear(criteria, reference.criteria, TIGHT), "criteria");
    });

    it(`${reference.model}: summary_frame's mean and bounds`, () => {
      assert.ok(tableNear(etsTable(reference, reference.internal), reference.forecast, TIGHT));
    });
  });
});

describe("ETS's fit", () => {
  etsCases.forEach((reference) => {
    it(`${reference.model}: a log-likelihood no lower than statsmodels', and the tight optimum's answers where it reaches it`, () => {
      const fit = fitEts(etsSpec(reference), reference.y);
      assert.ok(!isSpreadsheetErrorValue(fit));
      assert.ok(fit.logLikelihood >= reference.llf - OBJECTIVE_SLACK * Math.abs(reference.llf), `${fit.logLikelihood} against ${reference.llf}`);
      if (Math.abs(fit.logLikelihood - reference.tightLlf) > SAME_OPTIMUM * Math.abs(reference.tightLlf)) return;
      assert.ok(allNear(fit.internal.slice(0, 4), reference.tightInternal.slice(0, 4), OPTIMUM_TOLERANCE), "smoothing parameters");
      assert.ok(tableNear(etsTable(reference, fit.internal), reference.tightForecast, OPTIMUM_TOLERANCE), "forecasts");
    });
  });
});

describe("HOLTWINTERS at statsmodels' parameters", () => {
  hwCases.forEach((reference) => {
    it(`${reference.model}: SSE, fitted values, forecasts, criteria and parameter names`, () => {
      const spec = hwSpec(reference);
      assert.ok(near(hwSse(spec, reference.params, reference.y), reference.paramsSse, TIGHT), "SSE");
      const path = hwPath(spec, reference.params, reference.y, reference.horizon);
      assert.ok(allNear(path.forecasts, reference.forecast, TIGHT), "forecasts");
      const criteria = hwCriteria(spec, reference.sse, reference.y.length).map(([, value]) => (typeof value === "number" ? value : Number.POSITIVE_INFINITY));
      assert.ok(allNear(criteria, reference.criteria, TIGHT), "criteria");
      const names = hwSummaryTable(spec, { params: reference.params, sse: reference.sse }, reference.y.length).map((row) => row[0]);
      assert.deepEqual(names.slice(0, reference.names.length), reference.names);
    });
  });

  it("gives statsmodels' fitted values from the reported parameters, which hold the fit's own but for a damped multiplicative trend", () => {
    hwCases
      .filter((reference) => !reference.model.toUpperCase().startsWith("MD"))
      .forEach((reference) => {
        const path = hwPath(hwSpec(reference), reference.params, reference.y, 0);
        assert.ok(allNear(path.fitted, reference.fitted, TIGHT), reference.model);
      });
  });
});

describe("HOLTWINTERS's fit", () => {
  hwCases.forEach((reference) => {
    it(`${reference.model}: an SSE no higher than statsmodels', and the tight optimum's answers where it reaches it`, () => {
      const spec = hwSpec(reference);
      const fit = fitHoltWinters(spec, reference.y);
      assert.ok(!isSpreadsheetErrorValue(fit));
      assert.ok(fit.sse <= reference.sse * (1 + OBJECTIVE_SLACK), `${fit.sse} against ${reference.sse}`);
      if (Math.abs(fit.sse - reference.tightSse) > SAME_OPTIMUM * reference.tightSse) return;
      const forecasts = hwPath(spec, reportedParams(spec, fit.params), reference.y, reference.horizon).forecasts;
      assert.ok(
        allNear([fit.params[0] ?? 0, fit.params[5] ?? 1], [reference.tightParams[0] ?? 0, reference.tightParams[5] ?? 1], OPTIMUM_TOLERANCE),
        "α and φ",
      );
      assert.ok(allNear(forecasts, reference.tightForecast, OPTIMUM_TOLERANCE), "forecasts");
    });
  });
});

const methodOf = (text: string): ThetaMethod => (text.startsWith("mul") ? "mul" : "add");

const thetaParts = (reference: ThetaCase): ThetaParts => ({
  method: methodOf(reference.method),
  seasonal: reference.seasonal ? reference.seasonalFactors : [],
  b0: reference.b0,
  alpha: reference.alpha,
  oneStep: reference.oneStep,
  sigma2: reference.sigma2,
});

const flatBounds = (reference: ThetaCase): number[] => reference.forecast.flatMap((mean, i) => [mean, reference.lower[i] ?? 0, reference.upper[i] ?? 0]);

describe("THETA", () => {
  thetaCases.forEach((reference) => {
    const label = `period ${reference.period ?? "none"}, theta ${reference.theta}`;
    it(`${label}: the forecasts and bounds at statsmodels' b0, alpha and sigma2`, () => {
      const rows = thetaForecasts(thetaParts(reference), reference.y.length, reference.horizon, reference.theta);
      assert.ok(allNear(rows.flat(), flatBounds(reference), TIGHT));
    });

    it(`${label}: the seasonality test, the method, b0, alpha, sigma2 and the forecasts of the engine's fit`, () => {
      if (reference.period !== null) assert.equal(isSeasonal(reference.y, reference.period), reference.seasonal);
      const parts = fitTheta(reference.y, reference.period ?? undefined);
      assert.ok(!isSpreadsheetErrorValue(parts));
      assert.equal(parts.method, thetaParts(reference).method);
      assert.ok(allNear(parts.seasonal, thetaParts(reference).seasonal, TIGHT), "seasonal factors");
      assert.ok(near(parts.b0, reference.b0, TIGHT), "b0");
      assert.ok(near(parts.alpha, reference.tightAlpha, ALPHA_TOLERANCE), "alpha");
      assert.ok(near(parts.sigma2, reference.tightSigma2, VARIANCE_TOLERANCE), "sigma2");
      assert.ok(
        allNear(thetaForecasts(parts, reference.y.length, reference.horizon, reference.theta).flat(), flatBounds(reference), THETA_TOLERANCE),
        "forecasts",
      );
    });
  });
});

describe("numpy's legacy normal draws", () => {
  allCases.filter(isNormalsCase).forEach((reference) => {
    it(`seed ${reference.seed}`, () => {
      const normal = legacyNormals(reference.seed);
      assert.ok(
        allNear(
          reference.values.map(() => normal()),
          reference.values,
          1e-15,
        ),
      );
    });
  });
});
