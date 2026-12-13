// ANOVA.TABLE, ANOVA2 and ANOVA.TEST's "welch": the Analysis ToolPak's analysis of variance tables,
// which are not Excel formulas. Checked against statsmodels' anova_lm and scipy's f_oneway (the
// fixture written by tests/tools/generate_anova_reference.py), the issue's examples, the argument
// rules, and properties over generated groups. Generated cases print their seed; rerun one with
// ANOVA_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valuesOf } from "./formulaColumns.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { expectReferenceCases, isClose, referenceTables, rowsOf } from "./scipyReference.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { oneWayTable, twoFactorTable, welchAnova, welchTable } from "../../src/engine/functions/anova-math.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";

const FIXTURE = "anova-reference.json";
// Least squares leaves rounding noise in a sum of squares that is exactly 0, so a sum of squares is
// also compared to this share of the table's largest.
const SQUARES_FLOOR = 1e-12;

// The issue writes some values rounded.
const ROUNDED = 1e-4;
const SOURCE_HEADER = ["Source of Variation", "SS", "df", "MS", "F", "P-value", "F crit"];

const largestNumber = (values: readonly string[][]): number =>
  values.flat().reduce((largest, value) => (Number.isFinite(Number(value)) && value !== "" ? Math.max(largest, Math.abs(Number(value))) : largest), 0);

/** A fixture cell: text, an error or a blank exactly; a number within 1e-9, a sum or mean of squares
 *  also within SQUARES_FLOOR of the table's largest. */
function cellMatches(actual: CellValue | undefined, expected: string, isSquares: boolean, largest: number): boolean {
  if (expected === "" || Number.isNaN(Number(expected))) return actual === expected;
  return isClose(actual, Number(expected), 1e-9, isSquares ? SQUARES_FLOOR * largest : 1e-300);
}

describe("against statsmodels and scipy", () => {
  it("ANOVA.TEST answers scipy's p, classic and Welch's, for every case of the fixture", () => {
    const cases = expectReferenceCases(FIXTURE);
    assert.ok(cases.some(({ formula }) => formula.includes('"welch"')));
    assert.ok(cases.some(({ value }) => value === "#DIV/0!"));
  });

  it("ANOVA.TABLE and ANOVA2 spill statsmodels' anova_lm table for every table of the fixture", () => {
    const tables = referenceTables(FIXTURE);
    ["=ANOVA.TABLE(", '"welch")', "=ANOVA2(", ",2)", ",3)"].forEach((part) =>
      assert.ok(
        tables.some(({ formula }) => formula.includes(part)),
        part,
      ),
    );
    tables.forEach(({ formula, columns, values }) => {
      const answer = spilledBeside(formula, rowsOf(columns));
      const header = values[0] ?? [];
      const largest = largestNumber(values);
      assert.equal(answer.length, values.length, formula);
      values.forEach((row, r) =>
        row.forEach((value, c) => {
          const isSquares = header[c] === "SS" || header[c] === "MS";
          assert.ok(
            cellMatches(answer[r]?.[c], value, isSquares, largest),
            `${formula} ${JSON.stringify(columns)} [${r},${c}]: ${String(answer[r]?.[c])} vs ${value}`,
          );
        }),
      );
    });
  });
});

const ISSUE = [
  [23, 25, 21, 22, 27],
  [30, 28, 31, 27, 29],
  [24, 26, 25, 23, 28],
];
const GROUPS = "A1:A5,B1:B5,C1:C5";
const REPLICATED = [
  [12, 18, 15],
  [14, 17, 16],
  [13, 19, 14],
  [14, 25, 15],
  [15, 24, 17],
  [16, 26, 16],
];
const UNREPLICATED = [
  [10, 12, 15],
  [11, 14, 16],
  [9, 12, 13],
  [12, 15, 18],
];

const closeRow = (row: readonly CellValue[] | undefined, expected: readonly (number | string)[]): boolean =>
  expected.every((value, index) => (typeof value === "string" ? row?.[index] === value : isClose(row?.[index], value, ROUNDED)));

describe("the issue's examples", () => {
  it("one-way: the table, eta squared, and ANOVA.TEST's p beside it", () => {
    const table = spilledBeside(`=ANOVA.TABLE(${GROUPS})`, rowsOf(ISSUE));
    assert.deepEqual(table[0], [...SOURCE_HEADER, "eta squared"]);
    assert.ok(
      closeRow(table[1], ["Between Groups", 76.933333, 2, 38.466667, 9.616666666666667, 0.0032164548483238262, 3.8852938346523924, 0.6157950907150479]),
    );
    assert.deepEqual(table[2], ["Within Groups", 48, 12, 4, "", "", "", ""]);
    assert.ok(closeRow(table[3], ["Total", 124.933333, 14, "", "", "", "", ""]));
    assert.ok(isClose(valuesOf([`=ANOVA.TEST(${GROUPS})`], ISSUE)[0], 0.0032164548483238262));
  });

  it("Welch: F and p, from ANOVA.TABLE and ANOVA.TEST", () => {
    const table = spilledBeside(`=ANOVA.TABLE(${GROUPS},"welch")`, rowsOf(ISSUE));
    assert.deepEqual(table[0], ["Source of Variation", "F", "df num", "df den", "P-value", "F crit"]);
    assert.ok(closeRow(table[1], ["Welch", 10.087564349974901, 2]));
    assert.ok(isClose(table[1]?.[4], 0.006894321966960067));
    assert.ok(isClose(valuesOf([`=ANOVA.TEST(${GROUPS},"WELCH")`], ISSUE)[0], 0.006894321966960067));
  });

  it("two factors with replication: Sample, Columns, Interaction, Within, Total", () => {
    const table = spilledBeside("=ANOVA2(A1:C6,3)", REPLICATED);
    assert.deepEqual(table[0], SOURCE_HEADER);
    assert.ok(closeRow(table[1], ["Sample", 50, 1, 50, 50, 1.298884e-5, 4.747225346722515]));
    assert.ok(closeRow(table[2], ["Columns", 189, 2, 94.5, 94.5, 4.528049e-8, 3.8852938346523924]));
    assert.ok(closeRow(table[3], ["Interaction", 31, 2, 15.5, 15.5, 4.723639e-4, 3.8852938346523924]));
    assert.deepEqual(table[4], ["Within", 12, 12, 1, "", "", ""]);
    assert.ok(closeRow(table[5], ["Total", 282, 17]));
  });

  it("two factors without replication: Rows, Columns, Error, Total", () => {
    const table = spilledBeside("=ANOVA2(A1:C4)", UNREPLICATED);
    assert.ok(closeRow(table[1], ["Rows", 22.916667, 3, 7.638889, 25, 0.000864, 4.757062663089414]));
    assert.ok(closeRow(table[2], ["Columns", 50.166667, 2, 25.083333, 82.090909]));
    assert.ok(closeRow(table[3], ["Error", 1.833333, 6, 0.305556, "", "", ""]));
    assert.equal(table.length, 5);
  });
});

const answer = (formula: string, columns: (number | string)[][] = ISSUE): CellValue | undefined => valuesOf([formula], columns)[0];
const spilled = (formula: string, rows: (number | string)[][]): CellValue[][] => spilledBeside(formula, rows);

/** The first cell `formula` spills beside `rows`: its error when it fails. */
const firstSpilled = (rows: (number | string)[][], formula: string): CellValue | undefined => spilled(formula, rows)[0]?.[0];

describe("argument rules", () => {
  it("the method is a last word past the second group, in any case; another word is #VALUE!", () => {
    assert.equal(answer(`=ANOVA.TEST(${GROUPS},"classic")`), answer(`=ANOVA.TEST(${GROUPS})`));
    assert.equal(answer(`=ANOVA.TEST(${GROUPS},"pooled")`), "#VALUE!");
    assert.equal(answer(`=ANOVA.TABLE(${GROUPS},"pooled")`), "#VALUE!");
    assert.equal(answer(`=ANOVA.TEST(${GROUPS},NA())`), "#N/A");
    // A number written in place, or the second argument, is a group, as LEVENE.TEST reads them.
    assert.equal(answer(`=ANOVA.TEST(${GROUPS},2)`), "#DIV/0!");
    assert.equal(answer('=ANOVA.TEST(A1:A5,"welch")'), "#DIV/0!");
  });

  it("one-way groups skip blanks and text, and an empty group is #DIV/0!", () => {
    const holed = [
      [23, "", 25, 21, "x", 22, 27],
      [30, 28, 31, 27, 29],
      [24, 26, 25, 23, 28],
    ];
    assert.deepEqual(spilled("=ANOVA.TABLE(A1:A7,B1:B5,C1:C5)", rowsOf(holed)), spilled(`=ANOVA.TABLE(${GROUPS})`, rowsOf(ISSUE)));
    assert.equal(
      answer("=ANOVA.TABLE(A1:A2,B1:B5)", [
        ["", ""],
        [1, 2, 3],
      ]),
      "#DIV/0!",
    );
    assert.equal(answer("=ANOVA.TABLE(A1:A5)"), "#ERROR!");
  });

  it("Welch needs two values in every group, and spread in each", () => {
    assert.equal(answer('=ANOVA.TEST(A1:A1,B1:B3,"welch")', [[1], [2, 3, 4]]), "#DIV/0!");
    assert.equal(
      answer('=ANOVA.TEST(A1:A3,B1:B3,"welch")', [
        [1, 1, 1],
        [2, 3, 4],
      ]),
      "#DIV/0!",
    );
    assert.equal(
      answer('=ANOVA.TABLE(A1:A3,B1:B3,"welch")', [
        [1, 1, 1],
        [2, 3, 4],
      ]),
      "#DIV/0!",
    );
  });
});

describe("argument rules", () => {
  it("no error variance: #DIV/0! in the F and P-value cells, the rest still answered", () => {
    const table = spilled(
      "=ANOVA.TABLE(A1:A3,B1:B3)",
      rowsOf([
        [5, 5, 5],
        [7, 7, 7],
      ]),
    );
    assert.deepEqual(table[1]?.slice(0, 6), ["Between Groups", 6, 1, 6, "#DIV/0!", "#DIV/0!"]);
    assert.equal(table[1]?.[7], 1);
    const flat = spilled("=ANOVA2(A1:B2)", [
      [1, 2],
      [3, 4],
    ]);
    assert.deepEqual(flat[1]?.slice(4, 6), ["#DIV/0!", "#DIV/0!"]);
  });

  it("one value in every group leaves no error degrees of freedom: #DIV/0! where the error divides", () => {
    const table = spilled("=ANOVA.TABLE(A1:A1,B1:B1)", [[1, 2]]);
    assert.deepEqual(table[1], ["Between Groups", 0.5, 1, 0.5, "#DIV/0!", "#DIV/0!", "#DIV/0!", 1]);
    assert.deepEqual(table[2], ["Within Groups", 0, 0, "#DIV/0!", "", "", "", ""]);
    assert.equal(answer("=ANOVA.TEST(A1:A1,B1:B1)", [[1], [2]]), "#DIV/0!");
  });
});

describe("argument rules", () => {
  it("ANOVA2 refuses unbalanced, non-numeric and too small tables", () => {
    assert.equal(firstSpilled(REPLICATED, "=ANOVA2(A1:C6,4)"), "#N/A");
    assert.equal(firstSpilled(REPLICATED, "=ANOVA2(A1:C6,0)"), "#NUM!");
    assert.equal(firstSpilled(REPLICATED, '=ANOVA2(A1:C6,"x")'), "#VALUE!");
    assert.equal(firstSpilled(REPLICATED, "=ANOVA2(A1:C6,6)"), "#DIV/0!");
    assert.equal(firstSpilled(REPLICATED, "=ANOVA2(A1:A6,3)"), "#DIV/0!");
    assert.equal(
      firstSpilled(
        [
          [1, 2, 3],
          [4, "", 6],
        ],
        "=ANOVA2(A1:C2)",
      ),
      "#VALUE!",
    );
    assert.equal(
      firstSpilled(
        [
          [1, 2, 3],
          [4, "a", 6],
        ],
        "=ANOVA2(A1:C2)",
      ),
      "#VALUE!",
    );
    assert.equal(
      firstSpilled(
        [
          [1, 2, 3],
          [4, 5, 6],
        ],
        "=ANOVA2(A1:C2,2.9)",
      ),
      "#DIV/0!",
    );
    assert.equal(answer("=ANOVA2({1,2;3,#N/A})"), "#N/A");
  });

  it("rows_per_sample is truncated, and an array is read as a table", () => {
    assert.deepEqual(spilled("=ANOVA2(A1:C6,3.7)", REPLICATED), spilled("=ANOVA2(A1:C6,3)", REPLICATED));
    assert.deepEqual(spilled("=ANOVA2({10,12,15;11,14,16;9,12,13;12,15,18})", [[0]]), spilled("=ANOVA2(A1:C4)", UNREPLICATED));
  });
});

describe("the rules alone (anova-math.ts)", () => {
  it("refuse too few groups, empty groups and groups Welch cannot weigh", () => {
    [[], [[1, 2, 3]], [[1, 2], []]].forEach((groups) => {
      assert.equal(oneWayTable(groups), DIV_ZERO_ERROR, JSON.stringify(groups));
      assert.equal(welchTable(groups), DIV_ZERO_ERROR, JSON.stringify(groups));
    });
    assert.equal(welchAnova([[1], [2, 3]]), DIV_ZERO_ERROR);
    assert.equal(
      welchAnova([
        [1, 1],
        [2, 3],
      ]),
      DIV_ZERO_ERROR,
    );
  });

  it("refuse unbalanced and one-level designs", () => {
    assert.equal(
      twoFactorTable(
        [
          [1, 2],
          [3, 4],
          [5, 6],
        ],
        2,
      ),
      NA_ERROR,
    );
    assert.equal(
      twoFactorTable(
        [
          [1, 2],
          [3, 4],
        ],
        2,
      ),
      DIV_ZERO_ERROR,
    );
    assert.equal(twoFactorTable([[1], [3]], 1), DIV_ZERO_ERROR);
    assert.equal(twoFactorTable([], 1), DIV_ZERO_ERROR);
  });
});

describe("the rules alone (anova-math.ts)", () => {
  it("answer #NUM! in the cells whose sums of squares overflow, as ANOVA.TEST does", () => {
    const table = oneWayTable([
      [1e200, 2e200, 3e200],
      [4e200, 5e200, 7e200],
    ]);
    assert.ok(Array.isArray(table));
    assert.deepEqual(table[1]?.slice(1, 6), [NUM_ERROR, 1, NUM_ERROR, NUM_ERROR, NUM_ERROR]);
    assert.equal(
      answer("=ANOVA.TEST(A1:A3,B1:B3)", [
        [1e200, 2e200, 3e200],
        [4e200, 5e200, 7e200],
      ]),
      "#NUM!",
    );
    assert.equal(
      welchAnova([
        [1e200, 2e200],
        [3e200, 4e200],
      ]),
      NUM_ERROR,
    );
    assert.equal(
      welchAnova([
        [1e-200, 2e-200],
        [3e-200, 5e-200],
      ]),
      NUM_ERROR,
    );
  });
});

// ---------------------------------------------------------------- generated groups

const baseSeed = Number(process.env["ANOVA_SEED"] ?? Date.now() % 1_000_000);
const CASES = 40;

const sample = (random: Random, size: number): number[] => Array.from({ length: size }, () => Math.round((random() * 20 - 5) * 10) / 10);
const groupsOf = (random: Random, count: number): number[][] => Array.from({ length: count }, () => sample(random, 2 + Math.floor(random() * 10)));
const rangesOf = (groups: readonly unknown[][]): string => groups.map((group, index) => `${"ABCDEF"[index]}1:${"ABCDEF"[index]}${group.length}`).join(",");
const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
const squares = (values: readonly number[]): number => values.reduce((sum, value) => sum + (value - mean(values)) ** 2, 0);

describe(`generated groups (seed ${baseSeed}; rerun with ANOVA_SEED=${baseSeed})`, () => {
  it("the sums of squares add up to the total about the grand mean; the p is ANOVA.TEST's and F crit is F.INV.RT's", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach((_, index) => {
      const groups = groupsOf(random, 2 + Math.floor(random() * 4));
      const refs = rangesOf(groups);
      const table = spilledBeside(`=ANOVA.TABLE(${refs})`, rowsOf(groups));
      const [between, within] = [table[1] ?? [], table[2] ?? []];
      const [p, critical] = valuesOf([`=ANOVA.TEST(${refs})`, `=F.INV.RT(0.05,${String(between[2])},${String(within[2])})`], groups);
      const label = `case ${index} ${JSON.stringify(groups)}`;
      assert.ok(isClose(table[3]?.[1], squares(groups.flat()), 1e-9, 1e-9), label);
      assert.equal(between[5], p, label);
      assert.equal(between[6], critical, label);
      assert.equal(table[3]?.[2], groups.flat().length - 1, label);
    });
  });

  it("two groups: Welch's p is T.TEST's unequal-variance p, and the classic p T.TEST's pooled one", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach((_, index) => {
      const groups = groupsOf(random, 2);
      const refs = rangesOf(groups);
      const [welch, classic, unequal, pooled] = valuesOf(
        [`=ANOVA.TEST(${refs},"welch")`, `=ANOVA.TEST(${refs})`, `=T.TEST(${refs},2,3)`, `=T.TEST(${refs},2,2)`],
        groups,
      );
      const label = `case ${index} ${JSON.stringify(groups)}`;
      // A group that does not vary has an infinite weight: scipy's f_oneway answers NaN where T.TEST still answers.
      if (groups.some((group) => squares(group) === 0)) assert.equal(welch, "#DIV/0!", label);
      else assert.ok(typeof unequal === "number" ? isClose(welch, unequal, 1e-8, 1e-15) : welch === unequal, `${label} ${String(welch)} vs ${String(unequal)}`);
      assert.ok(typeof pooled === "number" ? isClose(classic, pooled, 1e-8, 1e-15) : classic === pooled, `${label} ${String(classic)} vs ${String(pooled)}`);
    });
  });

  it("ANOVA2's sources add up to the total, and its Columns SS is ANOVA.TABLE's between SS of the columns as groups", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: CASES }).forEach((_, index) => {
      const [levels, width, perSample] = [2 + Math.floor(random() * 3), 2 + Math.floor(random() * 3), pick(random, [1, 2, 3])];
      const rows = Array.from({ length: levels * perSample }, () => sample(random, width));
      const table = spilledBeside(`=ANOVA2(A1:${"ABCDEF"[width - 1]}${rows.length},${perSample})`, rows);
      const label = `case ${index} ${JSON.stringify(rows)} per ${perSample}`;
      const parts = table.slice(1, -1).reduce((sum, row) => sum + Number(row[1]), 0);
      assert.ok(isClose(parts, squares(rows.flat()), 1e-9, 1e-9), label);
      assert.ok(isClose(table.at(-1)?.[1], squares(rows.flat()), 1e-9, 1e-9), label);
      assert.equal(table.at(-1)?.[2], rows.flat().length - 1, label);
      const columnsAsGroups = Array.from({ length: width }, (_column, column) => rows.map((row) => row[column] ?? 0));
      const oneWay = spilledBeside(`=ANOVA.TABLE(${rangesOf(columnsAsGroups)})`, rowsOf(columnsAsGroups));
      assert.ok(isClose(table[2]?.[1], Number(oneWay[1]?.[1]), 1e-9, 1e-9), `${label} columns' SS`);
    });
  });
});
