// AUTOREG, which Excel and Google Sheets do not have. Checked against statsmodels' AutoReg
// (fixtures/autoreg-reference.json, from tests/tools/generate_autoreg_reference.py): the coefficients and the
// forecasts for every trend. Then the argument rules both ways, and a generated property, which prints its
// seed; rerun it with AUTOREG_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { AUTOREG_TRENDS, autoregTable, fitAutoregression, forecasts, type AutoregTrend } from "../../src/engine/functions/autoreg-math.ts";
import { MAX_TABLE_ROWS } from "../../src/engine/cellArray.ts";
import { minimumNormSolution } from "../../src/engine/functions/pseudo-inverse-math.ts";
import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

// Both sides solve the same least squares by different factorisations.
const TOLERANCE = 1e-9;
// An exact AR recursion is recovered to rounding, scaled by the series' size.
const EXACT_TOLERANCE = 1e-7;

interface ReferenceCase {
  formula: string;
  values: number[];
  names: string[];
  params: number[];
  forecasts: number[];
}

const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((cell) => typeof cell === "number");
const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((cell) => typeof cell === "string");

const isReferenceCase = (value: unknown): value is ReferenceCase =>
  isObject(value) &&
  typeof Reflect.get(value, "formula") === "string" &&
  isNumbers(Reflect.get(value, "values")) &&
  isStrings(Reflect.get(value, "names")) &&
  isNumbers(Reflect.get(value, "params")) &&
  isNumbers(Reflect.get(value, "forecasts"));

const cases = referenceCases("autoreg-reference.json", isReferenceCase);

const near = (actual: CellValue | undefined, expected: number, tolerance = TOLERANCE): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected));

const column = (values: readonly number[]): number[][] => values.map((value) => [value]);

function expectCase({ formula, values, names, params, forecasts: ahead }: ReferenceCase): void {
  const table = spilledBeside(formula, column(values));
  const labels = [...names, ...ahead.map((_, index) => `forecast ${index + 1}`)];
  assert.deepEqual(
    table.map((row) => row[0]),
    labels,
    formula,
  );
  [...params, ...ahead].forEach((expected, row) =>
    assert.ok(near(table[row]?.[1], expected), `${formula} ${labels[row]}: ${String(table[row]?.[1])} vs ${expected}`),
  );
}

describe("against statsmodels' AutoReg", () => {
  it("answers the coefficients and forecasts of every case of the fixture", () => {
    cases.forEach(expectCase);
  });

  it("covers every trend, no lags, several lags and long horizons", () => {
    AUTOREG_TRENDS.forEach((trend) =>
      assert.ok(
        cases.some(({ formula }) => formula.endsWith(`"${trend}")`)),
        trend,
      ),
    );
    assert.ok(cases.some(({ names }) => !names.includes("y.L1")));
    assert.ok(cases.some(({ names }) => names.includes("y.L4")));
    assert.ok(cases.some(({ forecasts: ahead }) => ahead.length > 6));
  });
});

const ISSUE = [1, 3, 2, 5, 4, 6, 5, 8, 7, 9];
const issue = (formula: string): CellValue[][] => spilledBeside(formula, column(ISSUE));
const rounded = (table: CellValue[][]): CellValue[][] => table.map((row) => row.map((cell) => (typeof cell === "number" ? Number(cell.toFixed(6)) : cell)));

describe("the issue's example", () => {
  it("answers constant 2.339474, lag-1 coefficient 0.681579 and forecasts 8.473684, 8.114958, 7.870459", () => {
    assert.deepEqual(rounded(issue("=AUTOREG(A1:A10,1,3)")), [
      ["const", 2.339474],
      ["y.L1", 0.681579],
      ["forecast 1", 8.473684],
      ["forecast 2", 8.114958],
      ["forecast 3", 7.870459],
    ]);
  });
});

describe("AUTOREG's arguments", () => {
  it("forecasts one point when horizon is left out or empty, none for 0, and reads trend in any case", () => {
    const three = issue("=AUTOREG(A1:A10,1,3)");
    assert.deepEqual(issue("=AUTOREG(A1:A10,1)"), three.slice(0, 3));
    assert.deepEqual(issue('=AUTOREG(A1:A10,1,,"c")'), three.slice(0, 3));
    assert.deepEqual(issue("=AUTOREG(A1:A10,1,0)"), three.slice(0, 2));
    assert.deepEqual(issue('=AUTOREG(A1:A10,1,3,"C")'), three);
    assert.deepEqual(issue("=AUTOREG(A1:A10,1.9,3.5)"), three);
  });

  it("gives the same answer for a series in a row", () => {
    assert.deepEqual(spilledBeside("=AUTOREG(A1:J1,1,3)", [ISSUE]), issue("=AUTOREG(A1:A10,1,3)"));
  });

  it("is #NUM! for a negative count or too few values for the terms", () => {
    [
      "=AUTOREG(A1:A10,-1)",
      "=AUTOREG(A1:A10,1,-1)",
      "=AUTOREG(A1:A10,-0.5)",
      "=AUTOREG(A1:A10,1,-0.5)",
      "=AUTOREG(A1:A10,5)",
      "=AUTOREG(A1:A10,100000000)",
      "=AUTOREG(A1:A10,1,2000000)",
    ].forEach((formula) => assert.deepEqual(issue(formula), [["#NUM!"]], formula));
  });

  it("answers no term at all with forecasts of 0, as statsmodels does, and #CALC! with no forecast either", () => {
    assert.deepEqual(issue('=AUTOREG(A1:A10,0,2,"n")'), [
      ["forecast 1", 0],
      ["forecast 2", 0],
    ]);
    assert.deepEqual(issue('=AUTOREG(A1:A10,0,0,"n")'), [["#CALC!"]]);
  });

  it("counts the trend's rows when checking that the table fits a sheet", () => {
    // A horizon of a whole sheet's rows fits alone, but not with the constant's row above it.
    assert.deepEqual(spilledBeside(`=AUTOREG(A1:A2,0,${MAX_TABLE_ROWS},"c")`, column([1, 2])), [["#NUM!"]]);
  });

  it("fits as many rows as terms exactly, as statsmodels allows", () => {
    const table = spilledBeside("=AUTOREG(A1:A3,1,1)", column([1, 2, 4]));
    assert.ok(near(table[0]?.[1], 0) && near(table[1]?.[1], 2) && near(table[2]?.[1], 8), JSON.stringify(table));
  });

  it("is #VALUE! for an unknown trend, a blank or text in the series, or a series of two columns, and passes an error on", () => {
    assert.deepEqual(issue('=AUTOREG(A1:A10,1,1,"ctt")'), [["#VALUE!"]]);
    assert.deepEqual(issue('=AUTOREG(A1:A10,"x")'), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside("=AUTOREG(A1:A4,1)", [[1], ["a"], [3], [4]]), [["#VALUE!"]]);
    assert.deepEqual(
      spilledBeside("=AUTOREG(A1:B4,1)", [
        [1, 2],
        [3, 4],
        [5, 6],
        [7, 8],
      ]),
      [["#VALUE!"]],
    );
    assert.equal(formulaValue("=AUTOREG({1;2;#N/A;4;5},1)"), "#N/A");
  });
});

describe("the AutoReg rules", () => {
  it("labels each coefficient as statsmodels does, trend terms first", () => {
    const fit = fitAutoregression(ISSUE, 2, "ct");
    assert.ok(!isSpreadsheetErrorValue(fit));
    assert.deepEqual(fit.names, ["const", "trend", "y.L1", "y.L2"]);
    assert.deepEqual(
      autoregTable(fit, [1]).map((row) => row[0]),
      ["const", "trend", "y.L1", "y.L2", "forecast 1"],
    );
  });

  it("is #NUM! for an empty series", () => {
    assert.equal(fitAutoregression([], 1, "c"), NUM_ERROR);
    assert.equal(fitAutoregression([], 0, "n"), NUM_ERROR);
  });
});

describe("the minimum-norm solution", () => {
  const nearAll = (actual: number[] | SpreadsheetError, expected: number[]): boolean =>
    Array.isArray(actual) && expected.every((value, index) => near(actual[index], value));

  it("is the exact solution of a full-rank system", () => {
    assert.ok(
      nearAll(
        minimumNormSolution(
          [
            [2, 0],
            [0, 4],
            [0, 0],
          ],
          [2, 8, 0],
        ),
        [1, 2],
      ),
    );
  });

  it("shares a duplicated column's weight equally, and is 0 for a design of zeros", () => {
    assert.ok(
      nearAll(
        minimumNormSolution(
          [
            [1, 1],
            [2, 2],
            [3, 3],
          ],
          [2, 4, 6],
        ),
        [1, 1],
      ),
    );
    assert.ok(
      nearAll(
        minimumNormSolution(
          [
            [0, 0],
            [0, 0],
          ],
          [1, 2],
        ),
        [0, 0],
      ),
    );
  });
});

const baseSeed = Number(process.env["AUTOREG_SEED"] ?? Date.now() % 1_000_000);
const ROUNDS = 60;

const uniform = (random: Random, low: number, high: number): number => low + (high - low) * random();

/** A series following y_t = c + d·t + Σ φ_k y_{t−k} exactly, its coefficients and the next values. */
function exactSeries(random: Random, trend: AutoregTrend, lags: number, length: number): { values: number[]; coefficients: number[] } {
  const constant = trend.includes("c") ? [uniform(random, -3, 3)] : [];
  const slope = trend.includes("t") ? [uniform(random, -0.2, 0.2)] : [];
  const phis = Array.from({ length: lags }, () => uniform(random, -0.4, 0.4) / Math.max(1, lags));
  const coefficients = [...constant, ...slope, ...phis];
  const values = Array.from({ length: lags }, () => uniform(random, -5, 5));
  Array.from({ length: length - lags }).forEach(() => {
    const time = values.length + 1;
    const regressors = [...constant.map(() => 1), ...slope.map(() => time), ...phis.map((_, k) => values[values.length - 1 - k] ?? 0)];
    values.push(regressors.reduce((sum, value, index) => sum + value * (coefficients[index] ?? 0), 0));
  });
  return { values, coefficients };
}

describe(`generated series (seed ${baseSeed}; rerun with AUTOREG_SEED=${baseSeed})`, () => {
  it("recovers the coefficients of an exact AR recursion and continues it in the forecasts", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const trend = pick(random, AUTOREG_TRENDS);
      const lags = 1 + Math.floor(random() * 4);
      const { values, coefficients } = exactSeries(random, trend, lags, 30 + Math.floor(random() * 30));
      const known = values.slice(0, -5);
      const fit = fitAutoregression(known, lags, trend);
      assert.ok(!isSpreadsheetErrorValue(fit), `${trend} ${lags}`);
      coefficients.forEach((expected, index) => assert.ok(near(fit.coefficients[index], expected, EXACT_TOLERANCE), `${trend} ${lags} ${fit.names[index]}`));
      forecasts(fit, known, 5).forEach((value, index) =>
        assert.ok(near(value, values[known.length + index] ?? Number.NaN, EXACT_TOLERANCE), `${trend} ${lags} forecast ${index + 1}`),
      );
    });
  });
});
