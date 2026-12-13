// POISSON.REG and WLS, which Excel does not have. Checked against statsmodels
// (fixtures/poisson-wls-reference.json, from tests/tools/generate_poisson_wls_reference.py), the
// argument rules both ways, and generated properties: the Poisson score vanishes at the fit, WLS with
// equal weights is OLS, and WLS with whole-number weights fits as OLS over rows repeated that often.
// Generated cases print their seed; rerun one with POISSON_WLS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { expectTable, isClose, summaryCases, type SummaryCase } from "./summaryTable.ts";
import { isCountOutcome } from "../../src/engine/functions/poisson-math.ts";
import { isWeighting } from "../../src/engine/functions/wls-math.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

const cases = summaryCases("poisson-wls-reference.json");
const casesOf = (name: string): SummaryCase[] => cases.filter(({ formula }) => formula.startsWith(`=${name}(`));

describe("against statsmodels", () => {
  it("answers POISSON.REG's and WLS's summaries for every case of the fixture", () => {
    cases.forEach(({ formula, rows, expected }) => expectTable(formula, rows, expected));
  });

  it("covers a fit without a constant, headers, summary FALSE, a collinear column and a weight of 0", () => {
    ["POISSON.REG", "WLS"].forEach((name) => {
      assert.ok(
        casesOf(name).some(({ formula }) => formula.includes(",FALSE,FALSE")),
        name,
      );
      assert.ok(
        casesOf(name).some(({ formula }) => formula.includes(",TRUE,TRUE")),
        name,
      );
      assert.ok(
        casesOf(name).some(({ formula }) => formula.endsWith(",TRUE,FALSE,FALSE)")),
        name,
      );
    });
    assert.ok(casesOf("WLS").some(({ expected }) => expected.some((row) => row[3] === "#N/A")));
    assert.ok(casesOf("WLS").some(({ rows }) => rows.some((row) => row.at(-1) === 0)));
  });
});

const COUNTS = [2, 3, 6, 7, 8, 9, 10, 12, 15].map((y, index) => [y, index]);
const WEIGHTED = [1.1, 2.3, 2.8, 4.5, 4.9, 6.8, 6.9, 9.6].map((y, index) => [y, index + 1, index + 1]);
// Counts this far from 1 square past the largest number.
const HUGE_SCALE = 1e300;
// The issue writes its figures to six decimals.
const ISSUE_DIGITS = 5e-7;
const labelled = (table: CellValue[][], label: string): CellValue[] => table.find((row) => row[0] === label) ?? [];
const firstCell = (formula: string, rows: StoredCellValue[][]): CellValue | undefined => spilledBeside(formula, rows)[0]?.[0];

describe("POISSON.REG's arguments", () => {
  it("answers the issue's coefficients, and statsmodels' default-tolerance errors to the digits that tolerance settles", () => {
    const table = spilledBeside("=POISSON.REG(A1:A9,B1:B9)", COUNTS);
    assert.ok(isClose(labelled(table, "const")[1], 1.176683, 0, ISSUE_DIGITS));
    assert.ok(isClose(labelled(table, "x1")[1], 0.194838, 0, ISSUE_DIGITS));
    assert.ok(isClose(labelled(table, "const")[2], 0.28317933, 0, ISSUE_DIGITS));
  });

  it("fits known_x 1, 2, 3, … when it is left out, as OLS", () => {
    const shifted = COUNTS.map(([y = 0, x = 0]) => [y, x + 1]);
    assert.deepEqual(spilledBeside("=POISSON.REG(A1:A9)", COUNTS), spilledBeside("=POISSON.REG(A1:A9,B1:B9)", shifted));
  });

  it("is #NUM! for a negative count, counts all 0, and data where a coefficient runs off to infinity", () => {
    assert.equal(firstCell("=POISSON.REG(A1:A9,B1:B9)", [[-1, 0], ...COUNTS.slice(1)]), "#NUM!");
    assert.equal(
      firstCell(
        "=POISSON.REG(A1:A9,B1:B9)",
        COUNTS.map(([, x = 0]) => [0, x]),
      ),
      "#NUM!",
    );
    const separated = [
      [0, 1],
      [0, 1],
      [0, 1],
      [3, 0],
      [2, 0],
      [4, 0],
    ];
    assert.equal(firstCell("=POISSON.REG(A1:A6,B1:B6)", separated), "#NUM!");
    assert.equal(
      firstCell(
        "=POISSON.REG(A1:A9,B1:C9)",
        COUNTS.map(([y = 0, x = 0]) => [y, x, 2 * x]),
      ),
      "#NUM!",
    );
  });

  it("is #VALUE! for text in the data and for flags that are not flags, as LOGIT", () => {
    assert.equal(firstCell("=POISSON.REG(A1:A9,B1:B9)", [["a", 0], ...COUNTS.slice(1)]), "#VALUE!");
    assert.equal(firstCell('=POISSON.REG(A1:A9,B1:B9,TRUE,FALSE,"x")', COUNTS), "#VALUE!");
    assert.equal(firstCell("=POISSON.REG(A1:A9,B1:B9,TRUE,FALSE,NA())", COUNTS), "#VALUE!");
    assert.equal(firstCell("=POISSON.REG(A1:A9,B1:B8)", COUNTS), "#REF!");
  });
});

describe("POISSON.REG's arguments", () => {
  it("scales deviance and Pearson χ² with counts near the largest number, without overflow", () => {
    const small = spilledBeside("=POISSON.REG(A1:A9,B1:B9)", COUNTS);
    const large = spilledBeside(
      "=POISSON.REG(A1:A9,B1:B9)",
      COUNTS.map(([y = 0, x = 0]) => [y * HUGE_SCALE, x]),
    );
    ["Deviance", "Pearson chi2"].forEach((label) => assert.ok(isClose(labelled(large, label)[1], Number(labelled(small, label)[1]) * HUGE_SCALE), label));
    assert.ok(isClose(labelled(large, "x1")[1], Number(labelled(small, "x1")[1])));
  });

  it("fits counts near the largest number without a constant, and keeps deviance at least 0 for an exact fit", () => {
    const huge = [
      [1e300, 1],
      [2e300, 2],
      [4e300, 3],
    ];
    const slope = Number(labelled(spilledBeside("=POISSON.REG(A1:A3,B1:B3,FALSE)", huge), "x1")[1]);
    const score = huge.reduce((sum, [y = 0, x = 0]) => sum + x * (y / 1e300 - Math.exp(slope * x - Math.log(1e300))), 0);
    assert.ok(Math.abs(score) < 1e-6, String(score));
    const exact = spilledBeside("=POISSON.REG(A1:A3,B1:B3)", huge);
    ["Deviance", "Pearson chi2"].forEach((label) => assert.ok(Number(labelled(exact, label)[1]) >= 0, label));
  });

  it("keeps only the header and coefficient rows when summary is FALSE", () => {
    const full = spilledBeside("=POISSON.REG(A1:A9,B1:B9)", COUNTS);
    assert.deepEqual(spilledBeside("=POISSON.REG(A1:A9,B1:B9,TRUE,FALSE,FALSE)", COUNTS), full.slice(0, 3));
    assert.equal(spilledBeside("=POISSON.REG(A1:A9,B1:B9,FALSE,FALSE,FALSE)", COUNTS).length, 2);
  });
});

describe("WLS's arguments", () => {
  it("answers the issue's coefficients", () => {
    const table = spilledBeside("=WLS(A1:A8,B1:B8,C1:C8)", WEIGHTED);
    assert.ok(isClose(labelled(table, "const")[1], -0.557381, 0, ISSUE_DIGITS));
    assert.ok(isClose(labelled(table, "x1")[1], 1.189048, 0, ISSUE_DIGITS));
  });

  it("is OLS for equal weights, whatever their size", () => {
    const ols = spilledBeside("=OLS(A1:A8,B1:B8)", WEIGHTED);
    [3, 1e-300, 1e300].forEach((weight) => {
      const wls = spilledBeside(
        "=WLS(A1:A8,B1:B8,C1:C8)",
        WEIGHTED.map(([y = 0, x = 0]) => [y, x, weight]),
      );
      ols.forEach((row, r) =>
        row.forEach((cell, c) => assert.ok(typeof cell === "number" ? isClose(wls[r]?.[c], cell, 1e-12) : wls[r]?.[c] === cell, `${weight} [${r},${c}]`)),
      );
    });
  });

  it("reads weights laid out as known_y: #REF! for another shape, #VALUE! for text, #NUM! below 0 or all 0", () => {
    assert.equal(firstCell("=WLS(A1:A8,B1:B8,C1:C7)", WEIGHTED), "#REF!");
    assert.equal(firstCell("=WLS(A1:A8,B1:B8,B1:C8)", WEIGHTED), "#REF!");
    assert.equal(firstCell("=WLS(A1:A8,B1:B8,C1:C8)", [[1.1, 1, "a"], ...WEIGHTED.slice(1)]), "#VALUE!");
    assert.equal(firstCell("=WLS(A1:A8,B1:B8,C1:C8)", [[1.1, 1, -1], ...WEIGHTED.slice(1)]), "#NUM!");
    assert.equal(
      firstCell(
        "=WLS(A1:A8,B1:B8,C1:C8)",
        WEIGHTED.map(([y = 0, x = 0]) => [y, x, 0]),
      ),
      "#NUM!",
    );
  });

  it("fits weights far apart while double precision still resolves them, and is #NUM! past that", () => {
    const line = [
      [2, 1],
      [4, 2],
      [6, 3],
    ];
    const withWeights = (weights: number[]): StoredCellValue[][] => line.map((row, index) => row.concat([weights[index] ?? 0]));
    const close = spilledBeside("=WLS(A1:A3,B1:B3,C1:C3)", withWeights([1e-10, 1, 1e10]));
    assert.ok(isClose(labelled(close, "const")[1], 0) && isClose(labelled(close, "x1")[1], 2));
    assert.equal(firstCell("=WLS(A1:A3,B1:B3,C1:C3)", withWeights([1e-20, 1, 1e20])), "#NUM!");
    assert.equal(firstCell("=WLS(A1:A3,B1:B3,C1:C3)", withWeights([1e-300, 1, 1e300])), "#NUM!");
  });

  it("drops the weights' first cell with the header, and keeps only the coefficients when summary is FALSE", () => {
    const headed = [["y", "x", "w"], ...WEIGHTED];
    const table = spilledBeside("=WLS(A1:A9,B1:B9,C1:C9,TRUE,TRUE)", headed);
    assert.equal(table[0]?.[0], "y");
    assert.equal(labelled(table, "x")[1], labelled(spilledBeside("=WLS(A1:A8,B1:B8,C1:C8)", WEIGHTED), "x1")[1]);
    assert.equal(spilledBeside("=WLS(A1:A8,B1:B8,C1:C8,TRUE,FALSE,FALSE)", WEIGHTED).length, 3);
    assert.equal(firstCell('=WLS(A1:A8,B1:B8,C1:C8,TRUE,FALSE,"x")', WEIGHTED), "#VALUE!");
  });
});

describe("the pure rules", () => {
  it("counts are numbers at least 0 and not all 0; weights likewise", () => {
    assert.ok(isCountOutcome([0, 1, 2.5]));
    [[], [0, 0], [1, -1], [1, Number.NaN], [1, Number.POSITIVE_INFINITY]].forEach((ys) => assert.ok(!isCountOutcome(ys), String(ys)));
    assert.ok(isWeighting([0, 1e-300, 2e-290]));
    assert.ok(isWeighting([0, 1, 2 ** 103]));
    [[], [0], [1, -0.5], [Number.NaN], [1e-300, 1, 1e300], [1, 2 ** 104]].forEach((weights) => assert.ok(!isWeighting(weights), String(weights)));
  });
});

// ---------------------------------------------------------------- generated data

const baseSeed = Number(process.env["POISSON_WLS_SEED"] ?? Date.now() % 1_000_000);
const CASES = 30;
const SCORE_TOLERANCE = 1e-7;
const MOST_WEIGHT = 4;

const numbersIn = (table: CellValue[][], column: number, count: number): number[] => table.slice(1, count + 1).map((row) => Number(row[column]));

/** x values and Poisson-like counts that rise and fall with x. */
function generatedCounts(random: Random): number[][] {
  const size = 8 + Math.floor(random() * 30);
  const slope = random() * 0.4 - 0.2;
  return Array.from({ length: size }, () => {
    const x = Math.round((random() * 10 - 5) * 10) / 10;
    return [Math.floor(Math.exp(1 + slope * x) * 2 * random()), x];
  });
}

describe(`generated data (seed ${baseSeed}; rerun with POISSON_WLS_SEED=${baseSeed})`, () => {
  it("the Poisson score Σ (y − μ)·[1, x] vanishes at POISSON.REG's coefficients", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach((_, index) => {
      const rows = generatedCounts(random);
      const table = spilledBeside(`=POISSON.REG(A1:A${rows.length},B1:B${rows.length})`, rows);
      if (table[0]?.[0] === "#NUM!") return;
      const [constant = 0, slope = 0] = numbersIn(table, 1, 2);
      const residuals = rows.map(([y = 0, x = 0]) => y - Math.exp(constant + slope * x));
      const total = rows.reduce((sum, [y = 0]) => sum + y, 0);
      const scores = [residuals.reduce((sum, value) => sum + value, 0), residuals.reduce((sum, value, row) => sum + value * (rows[row]?.[1] ?? 0), 0)];
      scores.forEach((score) => assert.ok(Math.abs(score) <= SCORE_TOLERANCE * Math.max(1, total), `case ${index}: score ${score}`));
    });
  });

  it("WLS with whole-number weights has the coefficients of OLS over each row repeated that many times", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach((_, index) => {
      const size = 5 + Math.floor(random() * 15);
      const rows = Array.from({ length: size }, () => [
        Math.round(random() * 100) / 10,
        Math.round(random() * 50) / 10,
        1 + Math.floor(random() * MOST_WEIGHT),
      ]);
      const repeated = rows.flatMap(([y = 0, x = 0, weight = 1]) => Array.from({ length: weight }, () => [y, x]));
      const wls = numbersIn(spilledBeside(`=WLS(A1:A${size},B1:B${size},C1:C${size})`, rows), 1, 2);
      const ols = numbersIn(spilledBeside(`=OLS(A1:A${repeated.length},B1:B${repeated.length})`, repeated), 1, 2);
      ols.forEach((coefficient, k) => assert.ok(isClose(wls[k], coefficient, 1e-9, 1e-9), `case ${index} coef ${k}: ${wls[k]} vs ${coefficient}`));
    });
  });
});
