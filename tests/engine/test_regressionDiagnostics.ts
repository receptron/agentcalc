// OLS's cov_type (HC0–HC3), BREUSCHPAGAN.TEST and LJUNGBOX.TEST, which Excel does not have. Checked
// against statsmodels (fixtures/regression-diagnostics-reference.json, from
// tests/tools/generate_regression_diagnostics_reference.py), the argument rules both ways, and generated
// properties. Generated cases print their seed; rerun one with DIAGNOSTICS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject, isRows, type ReferenceCell } from "./referenceTableCase.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { expectTable, isClose } from "./summaryTable.ts";
import { ljungBox } from "../../src/engine/functions/ljung-box-math.ts";
import { inverse } from "../../src/engine/functions/matrix-math.ts";
import { robustCovariance, waldF } from "../../src/engine/functions/robust-covariance-math.ts";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

interface ReferenceCase {
  formula: string;
  rows: ReferenceCell[][];
  expected: ReferenceCell[][];
}

const isReferenceCase = (value: unknown): value is ReferenceCase =>
  isObject(value) && typeof Reflect.get(value, "formula") === "string" && isRows(Reflect.get(value, "rows")) && isRows(Reflect.get(value, "expected"));

const cases = referenceCases("regression-diagnostics-reference.json", isReferenceCase);

const casesOf = (name: string): ReferenceCase[] => cases.filter(({ formula }) => formula.startsWith(`=${name}(`));

describe("against statsmodels", () => {
  it("answers OLS's robust summary, BREUSCHPAGAN.TEST and LJUNGBOX.TEST for every case of the fixture", () => {
    cases.forEach(({ formula, rows, expected }) => expectTable(formula, rows, expected));
  });

  it("covers every cov_type, a fit without a constant, a collinear column, headers, both Breusch-Pagan forms and model_df", () => {
    ["HC0", "HC1", "HC2", "HC3"].forEach((type) => assert.ok(casesOf("OLS").some(({ formula }) => formula.includes(`"${type}"`))));
    assert.ok(casesOf("OLS").some(({ formula }) => formula.includes(",FALSE,FALSE,")));
    assert.ok(casesOf("OLS").some(({ expected }) => expected.some((row) => row[3] === "#N/A")));
    assert.ok(casesOf("OLS").some(({ formula }) => formula.includes(",TRUE,TRUE,")));
    assert.ok(casesOf("BREUSCHPAGAN.TEST").some(({ formula }) => formula.endsWith(",FALSE)")));
    assert.ok(casesOf("BREUSCHPAGAN.TEST").some(({ formula }) => !formula.endsWith(",FALSE)")));
    assert.ok(casesOf("LJUNGBOX.TEST").some(({ expected }) => expected.some((row) => row[2] === "#NUM!")));
    assert.ok(casesOf("LJUNGBOX.TEST").some(({ formula }) => !formula.includes(",")));
  });
});

const ISSUE = [1.1, 2.3, 2.8, 4.5, 4.9, 6.8, 6.9, 9.6].map((y, index) => [y, index + 1]);
const labelled = (table: CellValue[][], label: string): CellValue[] => table.find((row) => row[0] === label) ?? [];

describe("OLS's cov_type", () => {
  it("leaves the summary as it was when cov_type is left out, empty or nonrobust", () => {
    const before = spilledBeside("=OLS(A1:A8,B1:B8)", ISSUE);
    assert.deepEqual(spilledBeside("=OLS(A1:A8,B1:B8,TRUE,FALSE)", ISSUE), before);
    assert.deepEqual(spilledBeside("=OLS(A1:A8,B1:B8,TRUE,FALSE,)", ISSUE), before);
    assert.deepEqual(spilledBeside('=OLS(A1:A8,B1:B8,TRUE,FALSE,"NonRobust")', ISSUE), before);
  });

  it("answers the issue's HC3 standard errors, in any case", () => {
    const table = spilledBeside('=OLS(A1:A8,B1:B8,TRUE,FALSE,"hc3")', ISSUE);
    assert.ok(isClose(labelled(table, "const")[2], 0.45146781496813826));
    assert.ok(isClose(labelled(table, "x1")[2], 0.13535406280339912));
  });

  it("reads a word it does not know, or an error, as #VALUE!, as OLS reads its flags", () => {
    assert.deepEqual(spilledBeside('=OLS(A1:A8,B1:B8,TRUE,FALSE,"HC4")', ISSUE), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside("=OLS(A1:A8,B1:B8,TRUE,FALSE,NA())", ISSUE), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside("=OLS(A1:A8,B1:B8,TRUE,FALSE,3)", ISSUE), [["#VALUE!"]]);
  });

  it("is #NUM! with no residual degrees of freedom, as the classic errors", () => {
    const rows = [
      [1, 1],
      [3, 2],
    ];
    assert.deepEqual(labelled(spilledBeside('=OLS(A1:A2,B1:B2,TRUE,FALSE,"HC0")', rows), "x1").slice(2), ["#NUM!", "#NUM!", "#NUM!", "#NUM!", "#NUM!"]);
  });

  it("is #NUM! for HC2 and HC3 when an observation has a leverage of 1, and answers HC0 and HC1 there", () => {
    const rows = [
      [1, 0],
      [2, 0],
      [4, 0],
      [3, 0],
      [9, 1],
    ];
    assert.equal(labelled(spilledBeside('=OLS(A1:A5,B1:B5,TRUE,FALSE,"HC2")', rows), "x1")[2], "#NUM!");
    assert.equal(labelled(spilledBeside('=OLS(A1:A5,B1:B5,TRUE,FALSE,"HC3")', rows), "F-statistic")[1], "#NUM!");
    assert.equal(typeof labelled(spilledBeside('=OLS(A1:A5,B1:B5,TRUE,FALSE,"HC1")', rows), "x1")[2], "number");
  });

  it("gives a perfect fit standard errors of 0, so t, p and F have no value", () => {
    const rows = [
      [3, 1],
      [5, 2],
      [7, 3],
      [9, 4],
    ];
    const table = spilledBeside('=OLS(A1:A4,B1:B4,TRUE,FALSE,"HC0")', rows);
    assert.deepEqual(labelled(table, "x1"), ["x1", 2, 0, "#NUM!", "#NUM!", 2, 2]);
    assert.equal(labelled(table, "F-statistic")[1], "#NUM!");
  });
});

describe("BREUSCHPAGAN.TEST's arguments", () => {
  it("answers the issue's LM, p, F and p", () => {
    const table = spilledBeside("=BREUSCHPAGAN.TEST(A1:A8,B1:B8)", ISSUE);
    [5.022848, 0.025015, 10.122789, 0.019037].forEach((value, index) => assert.ok(isClose(table[index]?.[1], value, 1e-6, 1e-6)));
  });

  it("fits known_x 1, 2, 3, … when it is left out, as OLS", () => {
    assert.deepEqual(spilledBeside("=BREUSCHPAGAN.TEST(A1:A8)", ISSUE), spilledBeside("=BREUSCHPAGAN.TEST(A1:A8,B1:B8)", ISSUE));
  });

  it("is #VALUE! for a robust flag that is not one, #REF! for known_x of another shape and #VALUE! for text", () => {
    assert.deepEqual(spilledBeside('=BREUSCHPAGAN.TEST(A1:A8,B1:B8,"x")', ISSUE), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside("=BREUSCHPAGAN.TEST(A1:A8,B1:B8,NA())", ISSUE), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside("=BREUSCHPAGAN.TEST(A1:A8,B1:B7)", ISSUE), [["#REF!"]]);
    assert.deepEqual(spilledBeside("=BREUSCHPAGAN.TEST(A1:A8,B1:B8)", [["a", 1], ...ISSUE.slice(1)]), [["#VALUE!"]]);
  });

  it("is #NUM! for a perfect fit, which leaves no residuals to test, in either form", () => {
    const rows = [
      [3, 1],
      [5, 2],
      [7, 3],
      [9, 4],
    ];
    assert.deepEqual(spilledBeside("=BREUSCHPAGAN.TEST(A1:A4,B1:B4)", rows), [["#NUM!"]]);
    assert.deepEqual(spilledBeside("=BREUSCHPAGAN.TEST(A1:A4,B1:B4,FALSE)", rows), [["#NUM!"]]);
  });

  it("has no p when x adds nothing to the constant", () => {
    const table = spilledBeside(
      "=BREUSCHPAGAN.TEST(A1:A8,C1:C8)",
      ISSUE.map(([y = 0, x = 0]) => [y, x, 5]),
    );
    assert.equal(table[1]?.[1], "#NUM!");
    assert.equal(table[3]?.[1], "#NUM!");
  });
});

const SERIES = [1, 3, 2, 5, 4, 6, 5, 8, 7, 9].map((value) => [value]);

describe("LJUNGBOX.TEST's arguments", () => {
  it("answers the issue's Q and p at lag 2", () => {
    const table = spilledBeside("=LJUNGBOX.TEST(A1:A10,2)", SERIES);
    assert.deepEqual(table[0], ["lag", "lb_stat", "lb_pvalue"]);
    assert.ok(isClose(table[2]?.[1], 6.45));
    assert.ok(isClose(table[2]?.[2], 0.039756, 1e-5));
  });

  it("reads a row as a column", () => {
    assert.deepEqual(spilledBeside("=LJUNGBOX.TEST(A1:J1,2)", [SERIES.flat()]), spilledBeside("=LJUNGBOX.TEST(A1:A10,2)", SERIES));
  });

  it("is #NUM! for lags or model_df out of range, #DIV/0! for a series that never varies, #VALUE! for a blank", () => {
    ["0", "10", "1.5", "-1"].forEach((lags) => assert.deepEqual(spilledBeside(`=LJUNGBOX.TEST(A1:A10,${lags})`, SERIES), [["#NUM!"]], lags));
    assert.deepEqual(spilledBeside("=LJUNGBOX.TEST(A1:A10,2,-1)", SERIES), [["#NUM!"]]);
    assert.deepEqual(spilledBeside("=LJUNGBOX.TEST(A1:A4)", SERIES), [["#NUM!"]]);
    assert.deepEqual(
      spilledBeside(
        "=LJUNGBOX.TEST(A1:A10,2)",
        SERIES.map(() => [4]),
      ),
      [["#DIV/0!"]],
    );
    assert.deepEqual(spilledBeside("=LJUNGBOX.TEST(A1:A10,2)", [[""], ...SERIES.slice(1)]), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside('=LJUNGBOX.TEST(A1:A10,"x")', SERIES), [["#VALUE!"]]);
  });
});

describe("the pure rules", () => {
  it("HC1 is HC0 times n / df, and no residual degrees of freedom is #NUM!", () => {
    const design = [
      [1, 1, 1, 1, 1],
      [1, 2, 3, 4, 6],
    ];
    const residuals = [0.5, -0.25, -0.5, 0.75, -0.5];
    const hc0 = robustCovariance(design, residuals, true, "hc0");
    const hc1 = robustCovariance(design, residuals, true, "hc1");
    assert.ok(!isSpreadsheetErrorValue(hc0) && !isSpreadsheetErrorValue(hc1));
    hc0.forEach((row, i) => row.forEach((value, j) => assert.ok(isClose(hc1[i]?.[j], (value * 5) / 3))));
    assert.equal(robustCovariance(design, [0, 0], true, "hc0"), NUM_ERROR);
  });

  it("Wald F is b²/v for one coefficient, and #NUM! with nothing to test or a singular covariance", () => {
    assert.ok(
      isClose(
        waldF(
          [1, 3],
          [
            [9, 0],
            [0, 4],
          ],
          1,
        ),
        9 / 4,
      ),
    );
    assert.equal(waldF([1], [[1]], 1), NUM_ERROR);
    assert.equal(
      waldF(
        [1, 2],
        [
          [0, 0],
          [0, 0],
        ],
        0,
      ),
      NUM_ERROR,
    );
  });

  it("Ljung-Box over a series that alternates, and the errors", () => {
    const answer = ljungBox([1, -1, 1, -1, 1, -1], 1, 0);
    assert.ok(Array.isArray(answer));
    assert.ok(isClose(answer[1]?.[1], (6 * 8 * (5 / 6) ** 2) / 5));
    assert.equal(ljungBox([2, 2, 2], 1, 0), DIV_ZERO_ERROR);
    assert.equal(ljungBox([1, 2, 3], 3, 0), NUM_ERROR);
  });
});

// ---------------------------------------------------------------- generated data

const baseSeed = Number(process.env["DIAGNOSTICS_SEED"] ?? Date.now() % 1_000_000);
const CASES = 40;
const MOST_REGRESSORS = 3;
const SANDWICH_TOLERANCE = 1e-7;
const COV_TYPES = ["HC0", "HC1", "HC2", "HC3"];

const randomRows = (random: Random, size: number, width: number): number[][] =>
  Array.from({ length: size }, () => Array.from({ length: width + 1 }, () => Math.round((random() * 60 - 20) * 10) / 10));

const transpose = (matrix: number[][]): number[][] => (matrix[0] ?? []).map((_, col) => matrix.map((row) => row[col] ?? 0));
const product = (left: number[][], right: number[][]): number[][] =>
  left.map((row) => (right[0] ?? []).map((_, col) => row.reduce((sum, value, k) => sum + value * (right[k]?.[col] ?? 0), 0)));

/** The textbook HC0 standard errors: (XᵀX)⁻¹ Xᵀ diag(e²) X (XᵀX)⁻¹ by an LU inverse of the normal
 *  matrix, independent of the orthogonalisation the engine uses. */
function textbookHc0(rows: number[][], residuals: number[]): number[] {
  const x = rows.map((row) => [1, ...row.slice(1)]);
  const bread = inverse(product(transpose(x), x));
  assert.ok(!isSpreadsheetErrorValue(bread));
  const meat = product(transpose(x.map((row, i) => row.map((value) => value * (residuals[i] ?? 0) ** 2))), x);
  const covariance = product(product(bread, meat), bread);
  return covariance.map((row, i) => Math.sqrt(row[i] ?? 0));
}

/** y and 1 to MOST_REGRESSORS x columns, with a few more rows than coefficients, and their ranges. */
function generatedRegression(random: Random): { width: number; size: number; rows: number[][]; range: string } {
  const width = 1 + Math.floor(random() * MOST_REGRESSORS);
  const size = width + 3 + Math.floor(random() * 20);
  const lastColumn = String.fromCharCode("A".charCodeAt(0) + width);
  return { width, size, rows: randomRows(random, size, width), range: `A1:A${size},B1:${lastColumn}${size}` };
}

const columnOf = (table: CellValue[][], column: number, count: number): number[] =>
  table.slice(1, count + 1).map((row) => {
    const cell = row[column];
    return typeof cell === "number" ? cell : Number.NaN;
  });

describe(`generated data (seed ${baseSeed}; rerun with DIAGNOSTICS_SEED=${baseSeed})`, () => {
  it("HC0 equals the textbook sandwich, HC1 is it times √(n/df), and HC0 ≤ HC2 ≤ HC3", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach((_, index) => {
      const { width, size, rows, range } = generatedRegression(random);
      const residuals = spilledBeside(`=OLS.RESID(${range})`, rows).map((row) => Number(row[0]));
      const [hc0, hc1, hc2, hc3] = COV_TYPES.map((type) => columnOf(spilledBeside(`=OLS(${range},TRUE,FALSE,"${type}")`, rows), 2, width + 1));
      const df = size - width - 1;
      textbookHc0(rows, residuals).forEach((error, k) => {
        assert.ok(isClose(hc0?.[k], error, SANDWICH_TOLERANCE, SANDWICH_TOLERANCE), `case ${index} HC0 ${k}: ${hc0?.[k]} vs ${error}`);
        assert.ok(isClose(hc1?.[k], error * Math.sqrt(size / df), SANDWICH_TOLERANCE, SANDWICH_TOLERANCE), `case ${index} HC1 ${k}`);
        assert.ok((hc0?.[k] ?? 0) <= (hc2?.[k] ?? 0) * (1 + SANDWICH_TOLERANCE), `case ${index} HC2 ${k}`);
        assert.ok((hc2?.[k] ?? 0) <= (hc3?.[k] ?? 0) * (1 + SANDWICH_TOLERANCE), `case ${index} HC3 ${k}`);
      });
    });
  });

  it("Breusch-Pagan's LM is n·r² of the squared residuals on x, and Ljung-Box's Q never falls as the lag grows", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach((_, index) => {
      const size = 6 + Math.floor(random() * 30);
      const rows = randomRows(random, size, 1);
      const residuals = spilledBeside(`=OLS.RESID(A1:A${size},B1:B${size})`, rows).map((row) => Number(row[0]));
      const squared = rows.map((row, i) => [(residuals[i] ?? 0) ** 2, row[1] ?? 0]);
      const rSquared = spilledBeside(`=RSQ(A1:A${size},B1:B${size})`, squared)[0]?.[0];
      const lm = spilledBeside(`=BREUSCHPAGAN.TEST(A1:A${size},B1:B${size})`, rows)[0]?.[1];
      assert.ok(isClose(lm, size * Number(rSquared), SANDWICH_TOLERANCE, SANDWICH_TOLERANCE), `case ${index}: ${String(lm)} vs n·r²`);
      const table = spilledBeside(`=LJUNGBOX.TEST(A1:A${size},${size - 1})`, rows);
      const qs = table.slice(1).map((row) => Number(row[1]));
      qs.slice(1).forEach((q, lag) => assert.ok(q >= (qs[lag] ?? 0), `case ${index} lag ${lag + 2}`));
      table.slice(1).forEach((row) => assert.ok(Number(row[2]) >= 0 && Number(row[2]) <= 1, `case ${index} p`));
    });
  });
});
