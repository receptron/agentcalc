// OLS, OLS.RESID and VIF, which Excel does not have. Checked against statsmodels
// (fixtures/ols-reference.json, from tests/tools/generate_ols_reference.py), against LINEST and an
// independent normal-equations fit over generated data, and the argument rules both ways. Generated
// cases print their seed; rerun one with OLS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { durbinWatson, withoutHeader } from "../../src/engine/functions/ols-math.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

const RELATIVE_TOLERANCE = 1e-9;
// statsmodels' pseudo-inverse leaves a coefficient that is 0.6 as 0.599999999999999.
const ABSOLUTE_FLOOR = 1e-12;

const isClose = (actual: unknown, expected: number, tolerance = RELATIVE_TOLERANCE, floor = ABSOLUTE_FLOOR): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.abs(expected) + floor;

const sameCell = (actual: CellValue | undefined, expected: unknown): boolean =>
  typeof expected === "number" ? isClose(actual, expected) : actual === expected;

interface Answer {
  formula: string;
  expected: (number | string)[];
}

interface OlsCase {
  formula: string;
  rows: (number | string)[][];
  expected: (number | string)[][];
  residuals: Answer | null;
  vif: Answer | null;
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const isCell = (cell: unknown): cell is number | string => typeof cell === "number" || typeof cell === "string";
const isRows = (value: unknown): value is (number | string)[][] => Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every(isCell));
const isAnswer = (value: unknown): value is Answer | null =>
  value === null || (isObject(value) && typeof Reflect.get(value, "formula") === "string" && isRows([Reflect.get(value, "expected")]));
const isOlsCase = (value: unknown): value is OlsCase =>
  isObject(value) &&
  typeof Reflect.get(value, "formula") === "string" &&
  isRows(Reflect.get(value, "rows")) &&
  isRows(Reflect.get(value, "expected")) &&
  isAnswer(Reflect.get(value, "residuals")) &&
  isAnswer(Reflect.get(value, "vif"));

const cases = referenceCases("ols-reference.json", isOlsCase);

/** What `formula` spills beside `rows`, every cell kept (a summary row's blanks included). */
const spilled = (formula: string, rows: StoredCellValue[][]): CellValue[][] => spilledBeside(formula, rows);

const expectTable = (formula: string, rows: StoredCellValue[][], expected: unknown[][]): void => {
  const answer = spilled(formula, rows);
  assert.equal(answer.length, expected.length, `${formula}: ${answer.length} rows`);
  expected.forEach((row, r) =>
    row.forEach((cell, c) => assert.ok(sameCell(answer[r]?.[c], cell), `${formula} [${r},${c}]: ${String(answer[r]?.[c])} vs ${String(cell)}`)),
  );
};

describe("against statsmodels", () => {
  it("answers OLS's summary for every case of the fixture", () => {
    cases.forEach(({ formula, rows, expected }) => expectTable(formula, rows, expected));
  });

  it("answers OLS.RESID's residuals and VIF's factors for every case of the fixture", () => {
    cases.forEach(({ rows, residuals, vif }) => {
      if (residuals)
        expectTable(
          residuals.formula,
          rows,
          residuals.expected.map((residual) => [residual]),
        );
      if (vif) expectTable(vif.formula, rows, [vif.expected]);
    });
  });

  it("covers a fit without a constant, a collinear column, headers, and several regressors", () => {
    assert.ok(cases.some(({ formula }) => formula.includes(",FALSE")));
    assert.ok(cases.some(({ expected }) => expected.some((row) => row[3] === "#N/A")));
    assert.ok(cases.some(({ formula }) => formula.endsWith(",TRUE,TRUE)")));
    assert.ok(cases.some(({ expected }) => expected.filter((row) => /^x\d$/.test(String(row[0]))).length >= 3));
  });
});

const ISSUE = [
  [2, 1],
  [1, 2],
  [4, 3],
  [3, 4],
  [6, 5],
  [5, 6],
];
const firstCell = (formula: string, rows: StoredCellValue[][]): CellValue | undefined => spilled(formula, rows)[0]?.[0];
const labelled = (table: CellValue[][], label: string): CellValue[] => table.find((row) => row[0] === label) ?? [];

describe("OLS's arguments", () => {
  it("fits known_x 1, 2, 3, … when it is left out, as LINEST", () => {
    assert.deepEqual(spilled("=OLS(A1:A6)", ISSUE), spilled("=OLS(A1:A6,B1:B6)", ISSUE));
  });

  it("reads const and has_header as LINEST reads its flags: an error or text that is not a flag is #VALUE!", () => {
    assert.equal(firstCell('=OLS(A1:A6,B1:B6,"x")', ISSUE), "#VALUE!");
    assert.equal(firstCell("=OLS(A1:A6,B1:B6,TRUE,NA())", ISSUE), "#VALUE!");
    assert.equal(labelled(spilled("=OLS(A1:A6,B1:B6,0)", ISSUE), "const").length, 0);
  });

  it("is #VALUE! for a cell that is not a number and #REF! for known_x of another shape, as LINEST", () => {
    assert.equal(firstCell("=OLS(A1:A6,B1:B6)", [[2, 1], ["a", 2], ...ISSUE.slice(2)]), "#VALUE!");
    assert.equal(firstCell("=OLS(A1:A6,B1:B6)", [[2, 1], ["=1/0", 2], ...ISSUE.slice(2)]), "#VALUE!");
    assert.equal(firstCell("=OLS(A1:A6,B1:B5)", ISSUE), "#REF!");
    assert.equal(firstCell("=OLS.RESID(A1:A6,B1:B5)", ISSUE), "#REF!");
  });

  it("takes names from the first column of each when known_y is a row and has_header is TRUE", () => {
    const table = spilled("=OLS(A1:G1,A2:G2,TRUE,TRUE)", [
      ["y", 2, 1, 4, 3, 6, 5],
      ["ads", 1, 2, 3, 4, 5, 6],
    ]);
    assert.equal(table[0]?.[0], "y");
    assert.ok(isClose(labelled(table, "ads")[4], 0.041562682215743454));
  });

  it("leaves t, p and the interval without a value when there are no residual degrees of freedom", () => {
    const table = spilled("=OLS(A1:A2,B1:B2)", [
      [1, 1],
      [3, 2],
    ]);
    assert.deepEqual(labelled(table, "x1").slice(2), ["#NUM!", "#NUM!", "#NUM!", "#NUM!", "#NUM!"]);
    assert.equal(labelled(table, "Adj. R-squared")[1], "#NUM!");
    assert.equal(labelled(table, "Df Residuals")[1], 0);
  });

  it("is #NUM! for t, p, F and Durbin-Watson of a perfect fit, its interval the coefficient itself", () => {
    const table = spilled("=OLS(A1:A4,B1:B4)", [
      [3, 1],
      [5, 2],
      [7, 3],
      [9, 4],
    ]);
    assert.deepEqual(labelled(table, "x1"), ["x1", 2, 0, "#NUM!", "#NUM!", 2, 2]);
    assert.equal(labelled(table, "F-statistic")[1], "#NUM!");
    assert.equal(labelled(table, "Durbin-Watson")[1], "#NUM!");
  });
});

describe("OLS.RESID and VIF", () => {
  it("lays the residuals out as known_y: a row for a row", () => {
    const row = spilled("=OLS.RESID(A1:F1,A2:F2)", [
      [2, 1, 4, 3, 6, 5],
      [1, 2, 3, 4, 5, 6],
    ]);
    assert.equal(row.length, 1);
    assert.ok(isClose(row[0]?.[1], -1.2571428571428571));
  });

  it("is 1 for one variable, and #DIV/0! for a variable the others explain", () => {
    assert.deepEqual(spilled("=VIF(B1:B6)", ISSUE), [[1]]);
    assert.deepEqual(
      spilled("=VIF(A1:C4)", [
        [1, 2, 3],
        [2, 1, 3],
        [3, 5, 8],
        [4, 4, 8],
      ]),
      [["#DIV/0!", "#DIV/0!", "#DIV/0!"]],
    );
    assert.deepEqual(
      spilled("=VIF(A1:B3)", [
        [1, 5],
        [2, 5],
        [4, 5],
      ])[0]?.[1],
      "#DIV/0!",
    );
  });

  it("is #VALUE! for a cell that is not a number", () => {
    assert.deepEqual(
      spilled("=VIF(A1:B2)", [
        [1, "a"],
        [2, 3],
      ]),
      [["#VALUE!"]],
    );
  });
});

describe("the pure rules", () => {
  it("Durbin-Watson is the squared steps over the squares, and #NUM! for residuals all 0", () => {
    assert.ok(isClose(durbinWatson([1, -1, 1]), 8 / 3));
    assert.equal(durbinWatson([0, 0, 0]), NUM_ERROR);
    assert.equal(durbinWatson([2]), 0);
  });

  it("a header is the first row of a column, the first column of a row", () => {
    assert.deepEqual(
      withoutHeader(
        [["y"], [1], [2]],
        [
          ["a", "b"],
          [3, 4],
          [5, 6],
        ],
      ),
      {
        yGrid: [[1], [2]],
        xGrid: [
          [3, 4],
          [5, 6],
        ],
        yName: "y",
        names: ["a", "b"],
      },
    );
    assert.deepEqual(withoutHeader([["y", 1, 2]], null), { yGrid: [[1, 2]], xGrid: null, yName: "y", names: null });
  });
});

// ---------------------------------------------------------------- generated data

const baseSeed = Number(process.env["OLS_SEED"] ?? Date.now() % 1_000_000);
const CASES = 60;
const MOST_REGRESSORS = 3;
const NORMAL_EQUATIONS_TOLERANCE = 1e-7;

/** x'x b = x'y solved by Gaussian elimination with partial pivoting, and (x'x)⁻¹'s diagonal:
 *  the textbook route, independent of LINEST's orthogonalisation. */
function normalEquations(design: number[][], ys: number[]): { solution: number[]; inverseDiagonal: number[] } {
  const size = design.length;
  const gram = design.map((left) => [
    ...design.map((right) => left.reduce((sum, value, row) => sum + value * (right[row] ?? 0), 0)),
    ...design.map((_, k) => (k === design.indexOf(left) ? 1 : 0)),
  ]);
  const moments = design.map((column) => column.reduce((sum, value, row) => sum + value * (ys[row] ?? 0), 0));
  const augmented = gram.map((row, index) => row.concat(moments[index] ?? 0));
  Array.from({ length: size }, (_, pivot) => pivot).forEach((pivot) => {
    const best = augmented
      .slice(pivot)
      .reduce((chosen, row, offset) => (Math.abs(row[pivot] ?? 0) > Math.abs(augmented[chosen]?.[pivot] ?? 0) ? pivot + offset : chosen), pivot);
    [augmented[pivot], augmented[best]] = [augmented[best] ?? [], augmented[pivot] ?? []];
    const lead = augmented[pivot] ?? [];
    const scale = lead[pivot] ?? 1;
    lead.forEach((value, column) => (lead[column] = value / scale));
    augmented.forEach((row, index) => {
      if (index === pivot) return;
      const factor = row[pivot] ?? 0;
      row.forEach((value, column) => (row[column] = value - factor * (lead[column] ?? 0)));
    });
  });
  return { solution: augmented.map((row) => row.at(-1) ?? 0), inverseDiagonal: augmented.map((row, index) => row[size + index] ?? 0) };
}

const randomData = (random: Random, size: number, width: number): number[][] =>
  Array.from({ length: size }, () => Array.from({ length: width + 1 }, () => Math.round((random() * 60 - 20) * 10) / 10));

describe(`generated data (seed ${baseSeed}; rerun with OLS_SEED=${baseSeed})`, () => {
  it("coefficients and standard errors equal the normal equations' and LINEST's, t their ratio", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach((_, index) => {
      const width = 1 + Math.floor(random() * MOST_REGRESSORS);
      const size = width + 3 + Math.floor(random() * 20);
      const rows = randomData(random, size, width);
      const ys = rows.map((row) => row[0] ?? 0);
      const design = [ys.map(() => 1), ...Array.from({ length: width }, (_column, k) => rows.map((row) => row[k + 1] ?? 0))];
      const { solution, inverseDiagonal } = normalEquations(design, ys);
      const residuals = ys.map((y, row) => y - design.reduce((sum, column, k) => sum + (column[row] ?? 0) * (solution[k] ?? 0), 0));
      const variance = residuals.reduce((sum, residual) => sum + residual * residual, 0) / (size - width - 1);
      const last = String.fromCharCode("A".charCodeAt(0) + width);
      const table = spilled(`=OLS(A1:A${size},B1:${last}${size})`, rows);
      const linest = spilled(`=LINEST(A1:A${size},B1:${last}${size},TRUE,TRUE)`, rows);
      solution.forEach((coefficient, k) => {
        const row = table[k + 1] ?? [];
        const error = Math.sqrt(variance * (inverseDiagonal[k] ?? 0));
        assert.ok(
          isClose(row[1], coefficient, NORMAL_EQUATIONS_TOLERANCE, NORMAL_EQUATIONS_TOLERANCE),
          `case ${index} coef ${k}: ${String(row[1])} vs ${coefficient}`,
        );
        assert.ok(isClose(row[2], error, NORMAL_EQUATIONS_TOLERANCE), `case ${index} se ${k}: ${String(row[2])} vs ${error}`);
        const linestColumn = k === 0 ? width : width - k;
        assert.equal(row[1], linest[0]?.[linestColumn], `case ${index} LINEST coef ${k}`);
        assert.equal(row[2], linest[1]?.[linestColumn], `case ${index} LINEST se ${k}`);
        assert.ok(isClose(row[3], Number(row[1]) / Number(row[2])), `case ${index} t ${k}`);
      });
    });
  });
});
