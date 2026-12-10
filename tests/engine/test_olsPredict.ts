// OLS.PREDICT, which Excel does not have. Checked against statsmodels' summary_frame
// (fixtures/ols-predict-reference.json, from tests/tools/generate_ols_predict_reference.py), the
// argument rules both ways, and generated properties: the mean is TREND's, the observation interval
// holds the mean's, and at known_x the squared mean_se sum to s² times the coefficients fitted.
// Generated cases print their seed; rerun one with OLS_PREDICT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { expectTable, isClose, summaryCases } from "./summaryTable.ts";
import { alphaOrError, PREDICTION_HEADER, predictionModel, predictionRow } from "../../src/engine/functions/ols-prediction-math.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

const cases = summaryCases("ols-predict-reference.json");
const SAMPLE = [1, 3, 4, 6, 8, 9, 11, 12].map((x, index) => [[2, 5, 4, 9, 7, 12, 10, 15][index] ?? 0, x]);
// The issue writes its figures to six decimals.
const ISSUE_DIGITS = 5e-7;
const PROPERTY_TOLERANCE = 1e-9;
const firstCell = (formula: string, rows: StoredCellValue[][]): CellValue | undefined => spilledBeside(formula, rows)[0]?.[0];
const numbers = (row: CellValue[] | undefined): number[] => (row ?? []).map((cell) => (typeof cell === "number" ? cell : Number.NaN));

describe("against statsmodels", () => {
  it("answers summary_frame for every case of the fixture", () => {
    cases.forEach(({ formula, rows, expected }) => expectTable(formula, rows, expected));
  });

  it("covers new_x left out, no constant, a collinear column, other alphas and a row-wise known_y", () => {
    assert.ok(cases.some(({ formula }) => /^=OLS\.PREDICT\(A1:A\d+,B1:B\d+\)$/u.test(formula)));
    assert.ok(cases.some(({ formula }) => formula.endsWith(",FALSE)")));
    assert.ok(cases.some(({ formula }) => formula.includes("B1:D")));
    assert.ok(cases.some(({ formula }) => formula.includes(",0.01")));
    assert.ok(cases.some(({ formula }) => formula.startsWith("=OLS.PREDICT(A1:") && formula.includes("1,A2:")));
  });
});

describe("OLS.PREDICT's arguments", () => {
  it("answers the issue's figures at x = 20", () => {
    const [header, row] = spilledBeside("=OLS.PREDICT(A1:A8,B1:B8,20)", SAMPLE);
    assert.deepEqual(header, PREDICTION_HEADER);
    [21.434884, 2.508758, 15.296174, 27.573594, 13.746084, 29.123683].forEach((expected, index) =>
      assert.ok(isClose(row?.[index], expected, 0, ISSUE_DIGITS), `${index}: ${String(row?.[index])}`),
    );
  });

  it("reads each cell of a one-variable new_x as a point, row by row", () => {
    const rows = SAMPLE.map((row, index) => [...row, index < 2 ? 20 + index : "", index < 2 ? 30 + index : ""]);
    const block = spilledBeside("=OLS.PREDICT(A1:A8,B1:B8,C1:D2)", rows).slice(1);
    const one = (x: number): CellValue[] => spilledBeside(`=OLS.PREDICT(A1:A8,B1:B8,${x})`, SAMPLE)[1] ?? [];
    assert.deepEqual(block, [one(20), one(30), one(21), one(31)]);
  });

  it("is #NUM! for alpha 0, 1 or beyond, and #VALUE! for alpha text", () => {
    ["0", "1", "-0.1", "1.5"].forEach((alpha) => assert.equal(firstCell(`=OLS.PREDICT(A1:A8,B1:B8,20,${alpha})`, SAMPLE), "#NUM!", alpha));
    assert.equal(firstCell('=OLS.PREDICT(A1:A8,B1:B8,20,"a")', SAMPLE), "#VALUE!");
  });

  it("is #REF! for new_x that does not hold one value per variable, and #VALUE! for a text x", () => {
    const two = SAMPLE.map(([y = 0, x = 0], index) => [y, x, x * x, index, index, index]);
    assert.equal(firstCell("=OLS.PREDICT(A1:A8,B1:C8,D1:F2)", two), "#REF!");
    assert.equal(firstCell('=OLS.PREDICT(A1:A8,B1:B8,"x")', SAMPLE), "#VALUE!");
    assert.equal(firstCell("=OLS.PREDICT(A1:A8,B1:B7)", SAMPLE), "#REF!");
  });

  it("answers the mean alone when no residual degrees of freedom are left", () => {
    const [, row] = spilledBeside("=OLS.PREDICT(A1:A2,B1:B2,5)", SAMPLE.slice(0, 2));
    assert.ok(isClose(row?.[0], 8, PROPERTY_TOLERANCE));
    assert.deepEqual(
      row?.slice(1),
      Array.from({ length: 5 }, () => "#NUM!"),
    );
  });

  it("gives a perfect fit intervals of no width", () => {
    const exact = SAMPLE.map(([, x = 0]) => [2 * x + 1, x]);
    const [, row] = spilledBeside("=OLS.PREDICT(A1:A8,B1:B8,20)", exact);
    assert.deepEqual(row, [41, 0, 41, 41, 41, 41]);
  });
});

describe("the rules", () => {
  it("takes alpha strictly between 0 and 1", () => {
    assert.equal(alphaOrError(0.05), 0.05);
    [0, 1, -1, 2, Number.NaN].forEach((alpha) => assert.equal(alphaOrError(alpha), NUM_ERROR, String(alpha)));
  });

  it("answers #NUM! for a mean that overflows", () => {
    const model = predictionModel({ ys: [1, 2, 4], columns: [[1, 2, 3]], byRows: false }, true);
    assert.deepEqual(
      predictionRow(model, [Number.MAX_VALUE], 0.05),
      Array.from({ length: PREDICTION_HEADER.length }, () => NUM_ERROR),
    );
  });

  it("predicts where y over x would overflow as a coefficient of its own", () => {
    const [yScale, xScale] = [2 ** 1000, 2 ** -1000];
    const model = predictionModel({ ys: [1, 2, 3, 4].map((y) => y * yScale), columns: [[1, 2, 3, 4].map((x) => x * xScale)], byRows: false }, true);
    const row = numbers(predictionRow(model, [5 * xScale], 0.05));
    assert.deepEqual(row, [5 * yScale, 0, 5 * yScale, 5 * yScale, 5 * yScale, 5 * yScale]);
  });

  it("keeps its digits for data far from 1, scaled as LINEST scales it", () => {
    const [yScale, xScale] = [2 ** 600, 2 ** -400];
    const small = predictionModel({ ys: [2, 5, 4, 9], columns: [[1, 3, 4, 6]], byRows: false }, true);
    const large = predictionModel({ ys: [2, 5, 4, 9].map((y) => y * yScale), columns: [[1, 3, 4, 6].map((x) => x * xScale)], byRows: false }, true);
    const [plain, scaled] = [predictionRow(small, [7], 0.05), predictionRow(large, [7 * xScale], 0.05)];
    numbers(plain).forEach((value, index) => assert.ok(isClose(numbers(scaled)[index] ?? 0, value * yScale, PROPERTY_TOLERANCE), String(index)));
  });
});

const baseSeed = Number(process.env["OLS_PREDICT_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 25;

/** n rows of y and `width` x columns, y linear in x plus noise. */
function generated(random: Random, n: number, width: number): number[][] {
  return Array.from({ length: n }, () => {
    const xs = Array.from({ length: width }, () => Math.round((random() * 60 - 20) * 10) / 10);
    return [xs.reduce((sum, x, index) => sum + x * (index + 1), 3) + (random() - 0.5) * 8, ...xs];
  });
}

const letter = (index: number): string => String.fromCodePoint(("A".codePointAt(0) ?? 0) + index);

/** One to three x variables over a few more rows than coefficients, with the ranges that read them. */
function generatedCase(random: Random): { rows: number[][]; width: number; range: string } {
  const width = 1 + Math.floor(random() * 3);
  const rows = generated(random, width + 4 + Math.floor(random() * 10), width);
  return { rows, width, range: `A1:A${rows.length},B1:${letter(width)}${rows.length}` };
}

describe(`generated data (seed ${baseSeed}; rerun with OLS_PREDICT_SEED=${baseSeed})`, () => {
  it("has TREND's mean, and an observation interval that holds the mean's", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: TRIALS }).forEach(() => {
      const { rows, range } = generatedCase(random);
      const predicted = spilledBeside(`=OLS.PREDICT(${range})`, rows).slice(1).map(numbers);
      const trend = spilledBeside(`=TREND(${range})`, rows).map((row) => row[0]);
      predicted.forEach(([mean = 0, , meanLow = 0, meanHigh = 0, obsLow = 0, obsHigh = 0], index) => {
        assert.ok(isClose(trend[index], mean, PROPERTY_TOLERANCE), `seed ${baseSeed} row ${index}`);
        assert.ok(obsLow <= meanLow && meanLow <= mean && mean <= meanHigh && meanHigh <= obsHigh, `seed ${baseSeed} row ${index}`);
      });
    });
  });

  it("sums the squared mean_se at known_x to s² times the coefficients fitted", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: TRIALS }).forEach(() => {
      const { rows, width, range } = generatedCase(random);
      const errors = spilledBeside(`=OLS.PREDICT(${range})`, rows)
        .slice(1)
        .map((row) => numbers(row)[1] ?? 0);
      const sey = numbers(spilledBeside(`=INDEX(LINEST(${range},TRUE,TRUE),3,2)`, rows)[0])[0] ?? 0;
      const total = errors.reduce((sum, se) => sum + se * se, 0);
      assert.ok(isClose(total, sey * sey * (width + 1), PROPERTY_TOLERANCE), `seed ${baseSeed + 1}`);
    });
  });
});
