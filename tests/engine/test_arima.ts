// ARIMA, ARIMA.FILTER and STATESPACE.LEVEL, which Excel and Google Sheets do not have. Checked against
// statsmodels 0.15.0 (fixtures/arima-reference.json, from tests/tools/generate_arima_reference.py).
// Everything that runs without the optimiser is pinned tightly at statsmodels' own parameters: the
// log-likelihood, the forecasts and their standard errors, the residuals, the smoothed states and the
// starting parameters. The fit is pinned through its objective: the engine's log-likelihood is never below
// statsmodels' (refitted to a tight tolerance from its own optimum) and within a small share of it; the
// parameters and standard errors to looser stated tolerances. Then the argument rules both ways, and
// generated properties, which print their seed; rerun them with ARIMA_SEED=<seed>.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import { COLUMN_LETTERS } from "./letterGridSheet.ts";
import { isObject } from "./referenceTableCase.ts";
import { referenceCases } from "./referenceFixture.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { horizonOf, withTrend, type Trend } from "../../src/engine/functions/arima-args-math.ts";
import { arimaFilter, arimaForecasts, constrained, unconstrained } from "../../src/engine/functions/arima-fit-math.ts";
import { arimaStateSpace, splitParams, type ArimaSpec } from "../../src/engine/functions/arima-model-math.ts";
import { startParams, type ArimaData } from "../../src/engine/functions/arima-start-math.ts";
import { discreteLyapunov } from "../../src/engine/functions/lyapunov-math.ts";
import { minimizeBfgs } from "../../src/engine/functions/quasi-newton-math.ts";
import { outerProductCovariance } from "../../src/engine/functions/score-covariance-math.ts";
import { levelFilter, levelForecasts, smoothedLevel } from "../../src/engine/functions/statespace-level-math.ts";
import { constrainStationary, unconstrainStationary } from "../../src/engine/functions/stationary-transform-math.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

// The filter at statsmodels' parameters: its 1e6 diffuse start leaves rounding of this size.
const FILTER_TOLERANCE = 1e-8;
// statsmodels' starting parameters are least squares on the same rows.
const START_TOLERANCE = 1e-9;
// The engine's log-likelihood may sit this share below statsmodels' tight optimum (rounding) ...
const OPTIMUM_SLACK = 1e-10;
// ... and this share above it (statsmodels' L-BFGS-B stops short on a flat ridge).
const OPTIMUM_SHARE = 1e-6;
// The parameters at two searches' optima, relative to max(1, |value|).
const PARAMETER_TOLERANCE = 1e-3;
// The "opg" standard errors from central differences against statsmodels' complex step, at its parameters ...
const ERROR_TOLERANCE = 1e-5;
// ... and from the engine's own optimum.
const FITTED_ERROR_TOLERANCE = 5e-2;
const SEED = Number(process.env["ARIMA_SEED"] ?? 1588);

interface ArimaCase {
  kind: "arima";
  y: (number | null)[];
  exog: number[][] | null;
  futureExog: number[][] | null;
  order: number[];
  seasonalOrder: number[];
  trend: Trend;
  horizon: number;
  names: string[];
  start: number[];
  params: number[];
  bse: number[];
  llf: number;
  aic: number;
  tightParams: number[];
  tightLlf: number;
  resid: (number | null)[];
  forecast: number[];
  forecastSe: number[];
}

interface LevelCase {
  kind: "level";
  y: (number | null)[];
  trend: boolean;
  horizon: number;
  names: string[];
  params: number[];
  bse: number[];
  llf: number;
  tightParams: number[];
  tightLlf: number;
  smoothed: number[][];
  forecast: number[];
  forecastSe: number[];
}

interface StartCase {
  kind: "start";
  y: number[];
  order: number[];
  seasonalOrder: number[];
  trend: Trend;
  start: number[];
}

const field = (value: object, name: string): unknown => Reflect.get(value, name);
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((cell) => typeof cell === "number");
const isPoints = (value: unknown): value is (number | null)[] => Array.isArray(value) && value.every((cell) => cell === null || typeof cell === "number");
const isMatrix = (value: unknown): value is number[][] => Array.isArray(value) && value.every(isNumbers);
const isTrend = (value: unknown): value is Trend => value === "n" || value === "c" || value === "t" || value === "ct";
const hasNumbers = (value: object, names: readonly string[]): boolean => names.every((name) => isNumbers(field(value, name)));

const isArimaCase = (value: unknown): value is ArimaCase =>
  isObject(value) &&
  field(value, "kind") === "arima" &&
  isPoints(field(value, "y")) &&
  isPoints(field(value, "resid")) &&
  [field(value, "exog"), field(value, "futureExog")].every((grid) => grid === null || isMatrix(grid)) &&
  isTrend(field(value, "trend")) &&
  hasNumbers(value, ["order", "seasonalOrder", "start", "params", "bse", "tightParams", "forecast", "forecastSe"]);

const isLevelCase = (value: unknown): value is LevelCase =>
  isObject(value) &&
  field(value, "kind") === "level" &&
  isPoints(field(value, "y")) &&
  typeof field(value, "trend") === "boolean" &&
  isMatrix(field(value, "smoothed")) &&
  hasNumbers(value, ["params", "bse", "tightParams", "forecast", "forecastSe"]);

const isStartCase = (value: unknown): value is StartCase =>
  isObject(value) && field(value, "kind") === "start" && isTrend(field(value, "trend")) && hasNumbers(value, ["y", "order", "seasonalOrder", "start"]);

const allCases = referenceCases(
  "arima-reference.json",
  (value: unknown): value is ArimaCase | LevelCase | StartCase => isArimaCase(value) || isLevelCase(value) || isStartCase(value),
);
const arimaCases = allCases.filter(isArimaCase);
const startCases = allCases.filter(isStartCase);
const levelCases = allCases.filter(isLevelCase);

const specOf = (reference: Pick<ArimaCase, "order" | "seasonalOrder">, regressors: number): ArimaSpec => {
  const [p = 0, d = 0, q = 0] = reference.order;
  const [seasonalP = 0, seasonalD = 0, seasonalQ = 0, period = 0] = reference.seasonalOrder;
  return { p, d, q, seasonalP, seasonalD, seasonalQ, period, regressors };
};

interface Model {
  spec: ArimaSpec;
  data: ArimaData;
  future: number[][];
}

function modelOf(reference: ArimaCase): Model {
  const regressors = withTrend(reference.trend, 0, reference.exog ?? reference.y.map(() => []));
  const future = withTrend(reference.trend, reference.y.length, reference.futureExog ?? Array.from({ length: reference.horizon }, () => []));
  return { spec: specOf(reference, regressors[0]?.length ?? 0), data: { observations: reference.y, regressors }, future };
}

const near = (actual: number, expected: number, tolerance: number): boolean => Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected));
const allNear = (actual: readonly number[], expected: readonly number[], tolerance: number): boolean =>
  actual.length === expected.length && actual.every((value, i) => near(value, expected[i] ?? Number.NaN, tolerance));

const label = (reference: ArimaCase): string => `ARIMA${JSON.stringify(reference.order)}${JSON.stringify(reference.seasonalOrder)} trend ${reference.trend}`;

describe("ARIMA's filter at statsmodels' parameters", () => {
  it("gives statsmodels' log-likelihood, residuals, forecasts and standard errors", () => {
    arimaCases.forEach((reference) => {
      const { spec, data, future } = modelOf(reference);
      const filtered = arimaFilter(spec, data, reference.params);
      assert.ok(filtered && near(filtered.logLikelihood, reference.llf, FILTER_TOLERANCE), `${label(reference)} log-likelihood`);
      const residuals = filtered.errors.map((error) => error ?? Number.NaN);
      assert.ok(
        residuals.every((value, t) => (reference.resid[t] === null ? Number.isNaN(value) : near(value, reference.resid[t] ?? 0, FILTER_TOLERANCE))),
        `${label(reference)} residuals`,
      );
      const forecasts = arimaForecasts(spec, data, reference.params, future) ?? [];
      assert.ok(
        allNear(
          forecasts.map(({ mean }) => mean),
          reference.forecast,
          FILTER_TOLERANCE,
        ),
        `${label(reference)} forecasts`,
      );
      assert.ok(
        allNear(
          forecasts.map(({ variance }) => Math.sqrt(variance)),
          reference.forecastSe,
          FILTER_TOLERANCE,
        ),
        `${label(reference)} standard errors`,
      );
    });
  });

  it("starts the search where statsmodels' start_params does", () => {
    arimaCases.forEach((reference) => {
      const { spec, data } = modelOf(reference);
      assert.ok(allNear(startParams(spec, data), reference.start, START_TOLERANCE), label(reference));
    });
  });

  it("starts a series too short for the sums of squares where statsmodels does", () => {
    startCases.forEach((reference) => {
      const regressors = withTrend(
        reference.trend,
        0,
        reference.y.map(() => []),
      );
      const spec = specOf(reference, regressors[0]?.length ?? 0);
      assert.ok(allNear(startParams(spec, { observations: reference.y, regressors }), reference.start, START_TOLERANCE), JSON.stringify(reference.order));
    });
  });

  it("gives statsmodels' opg standard errors at its parameters", () => {
    arimaCases.forEach((reference) => {
      const { spec, data } = modelOf(reference);
      const covariance = outerProductCovariance((params) => arimaFilter(spec, data, params)?.pointLikelihoods ?? [], reference.params);
      const errors = covariance?.map((row, i) => Math.sqrt(row[i] ?? Number.NaN)) ?? [];
      assert.ok(
        errors.every((value, i) => Math.abs(value - (reference.bse[i] ?? 0)) <= ERROR_TOLERANCE * (reference.bse[i] ?? 0)),
        label(reference),
      );
    });
  });
});

type Cells = readonly (readonly StoredCellValue[])[];
const cellsOf = (rows: Cells): SheetData["data"] => rows.map((row) => row.map((value) => ({ v: value })));
const sheetOf = (name: string, rows: Cells): SheetData => ({ name, data: cellsOf(rows) });
const columnOf = (points: readonly (number | null)[]): StoredCellValue[][] => points.map((point) => [point ?? ""]);
const lastColumn = (rows: Cells): string => COLUMN_LETTERS.charAt((rows[0]?.length ?? 1) - 1);
const rangeOn = (sheet: string, rows: Cells): string => `${sheet}!A1:${lastColumn(rows)}${rows.length}`;

/** What `formula` spills, with the series on sheet Y, exog on X and future exog on Z. */
function spillOf(formula: string, sheets: Record<string, Cells>): CellValue[][] {
  const data = Object.entries(sheets).map(([name, rows]) => sheetOf(name, rows));
  return new SpreadsheetEngine().calculateWorkbook([...data, sheetOf("F", [[formula]])]).at(-1)?.data ?? [];
}

const listOf = (values: readonly number[]): string => `{${values.join(",")}}`;

function arimaFormula(reference: ArimaCase, part: string): string {
  const exog = reference.exog ? rangeOn("X", reference.exog) : "";
  const future = reference.futureExog ? rangeOn("Z", reference.futureExog) : "";
  const series = rangeOn("Y", columnOf(reference.y));
  return `=ARIMA(${series}, ${listOf(reference.order)}, ${listOf(reference.seasonalOrder)}, ${reference.horizon}, ${exog}, ${future}, "${reference.trend}", "${part}")`;
}

const sheetsOf = (reference: ArimaCase): Record<string, Cells> => ({ Y: columnOf(reference.y), X: reference.exog ?? [[0]], Z: reference.futureExog ?? [[0]] });
const numbersAt = (table: CellValue[][], rows: number, column: number, from = 1): number[] =>
  Array.from({ length: rows }, (_, i) => table[from + i]?.[column]).map((cell) => (typeof cell === "number" ? cell : Number.NaN));
const labelled = (table: CellValue[][], name: string): number => {
  const cell = table.find((row) => row[0] === name)?.[1];
  return typeof cell === "number" ? cell : Number.NaN;
};

/** statsmodels' names with the trend's time column called "trend" (statsmodels numbers it among the x columns). */
function namesOf(reference: ArimaCase): string[] {
  const trend = [...(reference.trend.includes("c") ? ["const"] : []), ...(reference.trend.includes("t") ? ["trend"] : [])];
  const exog = (reference.exog?.[0] ?? []).map((_, i) => `x${i + 1}`);
  return [...trend, ...exog, ...reference.names.filter((name) => name !== "const" && !/^x\d+$/.test(name))];
}

/** The fitted log-likelihood sits at statsmodels' tight optimum: never below it past rounding, and close above. */
const atOptimum = (fitted: number, tight: number): boolean =>
  fitted >= tight - OPTIMUM_SLACK * Math.abs(tight) && fitted <= tight + OPTIMUM_SHARE * Math.abs(tight);

describe("ARIMA's fit against statsmodels", () => {
  it("reaches statsmodels' optimum, with its parameters, errors, criteria and forecasts", () => {
    arimaCases.forEach((reference) => {
      const table = spillOf(arimaFormula(reference, "summary"), sheetsOf(reference));
      const count = reference.params.length;
      assert.deepEqual(
        table.slice(1, count + 1).map((row) => row[0]),
        namesOf(reference),
        label(reference),
      );
      const fitted = labelled(table, "Log Likelihood");
      assert.ok(atOptimum(fitted, reference.tightLlf), `${label(reference)}: ${fitted} against ${reference.tightLlf}`);
      assert.ok(allNear(numbersAt(table, count, 1), reference.tightParams, PARAMETER_TOLERANCE), `${label(reference)} parameters`);
      const errors = numbersAt(table, count, 2);
      assert.ok(
        errors.every((value, i) => Math.abs(value - (reference.bse[i] ?? 0)) <= FITTED_ERROR_TOLERANCE * (reference.bse[i] ?? 0)),
        `${label(reference)} errors`,
      );
      assert.ok(near(labelled(table, "AIC"), reference.aic - 2 * (fitted - reference.llf), FILTER_TOLERANCE), `${label(reference)} AIC`);
    });
  });

  it("forecasts as statsmodels does from its fit", () => {
    arimaCases.forEach((reference) => {
      const table = spillOf(arimaFormula(reference, "forecast"), sheetsOf(reference));
      assert.deepEqual(table[0], ["mean", "mean_se", "mean_ci_lower", "mean_ci_upper"]);
      assert.ok(allNear(numbersAt(table, reference.horizon, 0), reference.forecast, PARAMETER_TOLERANCE), `${label(reference)} forecasts`);
      assert.ok(allNear(numbersAt(table, reference.horizon, 1), reference.forecastSe, PARAMETER_TOLERANCE), `${label(reference)} standard errors`);
    });
  });
});

describe("STATESPACE.LEVEL against statsmodels' UnobservedComponents", () => {
  it("gives its likelihood, smoothed states and forecasts at its parameters", () => {
    levelCases.forEach((reference) => {
      const filtered = levelFilter(reference.trend, reference.y, reference.params, true);
      assert.ok(near(filtered.logLikelihood, reference.llf, FILTER_TOLERANCE));
      const states = smoothedLevel(reference.trend, reference.params, filtered);
      reference.smoothed.forEach((row, state) =>
        assert.ok(
          allNear(
            states.map((point) => point[state] ?? Number.NaN),
            row,
            FILTER_TOLERANCE,
          ),
          `state ${state}`,
        ),
      );
      const forecasts = levelForecasts(reference.trend, reference.params, filtered, reference.horizon);
      assert.ok(
        allNear(
          forecasts.map(({ mean }) => mean),
          reference.forecast,
          FILTER_TOLERANCE,
        ),
      );
      assert.ok(
        allNear(
          forecasts.map(({ variance }) => Math.sqrt(variance)),
          reference.forecastSe,
          FILTER_TOLERANCE,
        ),
      );
    });
  });

  it("reaches statsmodels' optimum", () => {
    levelCases.forEach((reference) => {
      const series = rangeOn("Y", columnOf(reference.y));
      const table = spillOf(`=STATESPACE.LEVEL(${series}, ${reference.trend ? "TRUE" : "FALSE"}, "summary")`, { Y: columnOf(reference.y) });
      assert.deepEqual(
        table.slice(1, reference.names.length + 1).map((row) => row[0]),
        reference.names,
      );
      assert.ok(atOptimum(labelled(table, "Log Likelihood"), reference.tightLlf));
      assert.ok(allNear(numbersAt(table, reference.names.length, 1), reference.tightParams, PARAMETER_TOLERANCE));
    });
  });

  it("spills the smoothed level, and slope, along the series, filling missing points", () => {
    const reference = levelCases.find((candidate) => candidate.trend && candidate.y.includes(null));
    assert.ok(reference);
    const column = spillOf(`=STATESPACE.LEVEL(${rangeOn("Y", columnOf(reference.y))}, TRUE)`, { Y: columnOf(reference.y) });
    assert.equal(column.length, reference.y.length);
    assert.ok(column.every((row) => row.length === 2 && row.every((cell) => typeof cell === "number")));
    const row = spillOf(`=STATESPACE.LEVEL(Y!A1:${COLUMN_LETTERS.charAt(9)}1)`, { Y: [reference.y.slice(0, 10).map((point) => point ?? "")] });
    assert.equal(row.length, 1);
    assert.equal(row[0]?.length, 10);
  });
});

/** The answer of a formula over a short AR(1)-like series in column A. */
const SHORT_SERIES = [1.2, 0.4, 2.1, 1.7, 0.2, 1.1, 2.5, 1.9, 0.8, 1.4, 1.6, 0.9];
const answerOf = (formula: string, series: readonly StoredCellValue[] = SHORT_SERIES): CellValue =>
  spillOf(formula, { Y: series.map((value) => [value]) })[0]?.[0] ?? "";
const Y = `Y!A1:A${SHORT_SERIES.length}`;

describe("ARIMA's argument rules", () => {
  const cases: [string, string][] = [
    [`=ARIMA(${Y}, {1,0})`, "#VALUE!"],
    [`=ARIMA(${Y}, {1,0.5,0})`, "#NUM!"],
    [`=ARIMA(${Y}, {-1,0,0})`, "#NUM!"],
    [`=ARIMA(${Y}, {1,0,0}, {1,0,0,1})`, "#NUM!"],
    [`=ARIMA(${Y}, {1,0,0}, {1,0,0})`, "#VALUE!"],
    [`=ARIMA(${Y}, {1,1,0}, , , , , "c")`, "#NUM!"],
    [`=ARIMA(${Y}, {1,0,0}, , , , , "x")`, "#VALUE!"],
    [`=ARIMA(${Y}, {1,0,0}, , , , , , "nope")`, "#VALUE!"],
    [`=ARIMA(${Y}, {1,0,0}, , 0)`, "#NUM!"],
    [`=ARIMA(${Y}, {6,0,6})`, "#NUM!"],
    [`=ARIMA(${Y}, {1,0,0}, {1,1,1,60})`, "#NUM!"],
    [`=ARIMA(${Y}, {1,0,0}, , , Y!A1:A3)`, "#VALUE!"],
    [`=ARIMA(${Y}, {1,0,0}, , , , Y!A1:A3)`, "#VALUE!"],
    [`=ARIMA(${Y}, {1,0,0}, , 2, ${Y}, , , "forecast")`, "#VALUE!"],
    [`=ARIMA.FILTER(${Y}, {1,0,0}, {1, 0.5})`, "#VALUE!"],
    [`=ARIMA.FILTER(${Y}, {1,0,0}, {1, 0.5, -1})`, "#NUM!"],
    [`=ARIMA.FILTER(${Y}, {1,0,0}, {1, 1.5, 1})`, "#NUM!"],
    [`=STATESPACE.LEVEL(Y!A1:A2)`, "#NUM!"],
    [`=STATESPACE.LEVEL(${Y}, , "nope")`, "#VALUE!"],
    [`=ARIMA.FILTER(${Y}, {0,0,0}, {1}, , 100000000)`, "#NUM!"],
    [`=STATESPACE.LEVEL(${Y}, , "forecast", 100000000)`, "#NUM!"],
  ];
  cases.forEach(([formula, expected]) => {
    it(`${formula} is ${expected}`, () => {
      assert.equal(String(answerOf(formula)), expected);
    });
  });

  it("takes a horizon from 1 to 10000 steps, truncated, and refuses one outside", () => {
    assert.deepEqual([1, 2.9, 10_000, 10_000.5].map(horizonOf), [1, 2, 10_000, 10_000]);
    assert.ok([0.9, 0, -3, 10_001, Number.POSITIVE_INFINITY, Number.NaN].map(horizonOf).every((value) => String(value) === "#NUM!"));
  });

  it("reads a blank or #N/A point as missing and text as #VALUE!", () => {
    const withGap = SHORT_SERIES.map((value, i): StoredCellValue => (i === 4 ? "" : value));
    assert.equal(typeof answerOf(`=ARIMA.FILTER(${Y}, {1,0,0}, {1, 0.5, 1})`, withGap), "string");
    const table = spillOf(`=ARIMA(${Y}, {1,0,0}, , , , , , "residuals")`, { Y: withGap.map((value) => [value]) });
    assert.equal(String(table[4]?.[0]), "#N/A");
    assert.ok(table.every((row, i) => i === 4 || typeof row[0] === "number"));
    assert.equal(
      String(
        answerOf(
          `=ARIMA(${Y}, {1,0,0})`,
          SHORT_SERIES.map((value, i): StoredCellValue => (i === 3 ? "x" : value)),
        ),
      ),
      "#VALUE!",
    );
    assert.equal(
      String(
        answerOf(
          `=ARIMA(${Y}, {1,0,0})`,
          SHORT_SERIES.map((value, i): StoredCellValue => (i === 3 ? "=1/0" : value)),
        ),
      ),
      "#DIV/0!",
    );
  });

  it("spills a residual per point along a row series", () => {
    const table = spillOf(`=ARIMA(Y!A1:L1, {1,0,0}, , , , , , "residuals")`, { Y: [SHORT_SERIES] });
    assert.equal(table.length, 1);
    assert.equal(table[0]?.length, SHORT_SERIES.length);
  });
});

describe("the state-space pieces on abnormal inputs", () => {
  it("transforms an empty polynomial to an empty one, and a root on the circle to no free value", () => {
    assert.deepEqual(constrainStationary([]), []);
    assert.deepEqual(unconstrainStationary([]), []);
    assert.ok(!unconstrainStationary([1]).every(Number.isFinite));
    assert.ok(!unconstrainStationary([1.5, -0.2]).every(Number.isFinite));
  });

  it("finds no stationary covariance for a unit or explosive root", () => {
    assert.equal(discreteLyapunov([[1]], [[1]]), null);
    assert.equal(discreteLyapunov([[1.5]], [[1]]), null);
    assert.deepEqual(discreteLyapunov([[0]], [[2]]), [[2]]);
    assert.deepEqual(discreteLyapunov([[0.5]], [[0]]), [[0]]);
  });

  it("adds nothing to the likelihood for missing points, and forecasts from the start for an all-missing series", () => {
    const spec: ArimaSpec = { p: 1, d: 0, q: 0, seasonalP: 0, seasonalD: 0, seasonalQ: 0, period: 0, regressors: 0 };
    const data = { observations: [null, null, null], regressors: [[], [], []] };
    const filtered = arimaFilter(spec, data, [0.5, 1]);
    assert.equal(filtered?.logLikelihood, 0);
    assert.deepEqual(filtered?.errors, [null, null, null]);
    assert.deepEqual(
      arimaForecasts(spec, data, [0.5, 1], [[]])?.map(({ mean }) => mean),
      [0],
    );
  });

  it("reports no convergence for an objective that is nowhere finite", () => {
    assert.equal(minimizeBfgs(() => Number.NaN, [0, 0]).converged, false);
    assert.equal(minimizeBfgs((point) => -(point[0] ?? 0), [0]).converged, false);
  });

  it("leaves the standard errors out when the score carries no information", () => {
    assert.equal(
      outerProductCovariance((params) => params.map(() => 0), [1, 2]),
      null,
    );
  });
});

const gaussian = (random: Random): number => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

describe(`ARIMA's generated properties (seed ${SEED}, rerun with ARIMA_SEED=${SEED})`, () => {
  it("maps free reals to stationary coefficients and back", () => {
    forTrials(SEED, 200, (random) => {
      const free = Array.from({ length: 1 + Math.floor(random() * 5) }, () => 4 * gaussian(random));
      const coefficients = constrainStationary(free);
      assert.ok(allNear(unconstrainStationary(coefficients), free, 1e-6), JSON.stringify(free));
      const spec: ArimaSpec = { p: coefficients.length, d: 0, q: 0, seasonalP: 0, seasonalD: 0, seasonalQ: 0, period: 0, regressors: 0 };
      assert.ok(arimaStateSpace(spec, splitParams(spec, [...coefficients, 1])), "a stationary AR part has a stationary covariance");
      const params = [...coefficients, 2];
      assert.ok(allNear(constrained(spec, unconstrained(spec, params)), params, 1e-9));
    });
  });

  it("gives white noise the Gaussian likelihood and AR(1) its stationary variance and forecasts", () => {
    forTrials(SEED + 1, 50, (random) => {
      const values = Array.from({ length: 5 + Math.floor(random() * 30) }, () => 3 * gaussian(random));
      const variance = 0.1 + 4 * random();
      const noise: ArimaSpec = { p: 0, d: 0, q: 0, seasonalP: 0, seasonalD: 0, seasonalQ: 0, period: 0, regressors: 0 };
      const data = { observations: values, regressors: values.map(() => []) };
      const direct = values.reduce((sum, y) => sum - 0.5 * (Math.log(2 * Math.PI * variance) + (y * y) / variance), 0);
      assert.ok(near(arimaFilter(noise, data, [variance])?.logLikelihood ?? Number.NaN, direct, 1e-12));
      const phi = 1.8 * random() - 0.9;
      const stationary = discreteLyapunov([[phi]], [[variance]])?.[0]?.[0] ?? Number.NaN;
      assert.ok(near(stationary, variance / (1 - phi * phi), 1e-12));
      const ar: ArimaSpec = { ...noise, p: 1 };
      const steps = arimaForecasts(ar, data, [phi, variance], [[], [], []]) ?? [];
      const last = values[values.length - 1] ?? 0;
      assert.ok(
        allNear(
          steps.map(({ mean }) => mean),
          [phi * last, phi * phi * last, phi ** 3 * last],
          1e-12,
        ),
      );
    });
  });

  it("minimises a convex quadratic to its known minimum", () => {
    forTrials(SEED + 2, 50, (random) => {
      const centre = Array.from({ length: 1 + Math.floor(random() * 4) }, () => 5 * gaussian(random));
      const weights = centre.map(() => 0.5 + 3 * random());
      const minimum = minimizeBfgs(
        (point) => point.reduce((sum, x, i) => sum + (weights[i] ?? 1) * (x - (centre[i] ?? 0)) ** 2, 0),
        centre.map(() => 0),
      );
      assert.ok(minimum.converged && allNear(minimum.point, centre, 1e-6), JSON.stringify(centre));
    });
  });
});
