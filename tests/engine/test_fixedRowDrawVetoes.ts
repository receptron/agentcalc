// A fixed-row cell spelled as LET, a sampler or an earlier LET name (`LET$1`, `LHS$1`, `A$1`) is a reference, so it
// vetoes no draw-once reading (#970). Rerun the generated part with FIXED_ROW_DRAW_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isFixedRowColumnAt, runsOutsideFixedRowCells } from "../../src/engine/fixedRowColumn.ts";
import { decisionReader } from "../../src/engine/decisionReader.ts";
import { decisionSpans } from "../../src/engine/heldDecisions.ts";
import { EXCEL_ROWS } from "../../src/engine/excelGrid.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const DRAWS = [0.3, 0.8];
const GRID = [
  [1, 2],
  [2, 3],
];

/** Whether the run written from `from`, with `before` ahead of it, is a fixed-row cell's column. */
const columnAfter = ([before, from]: readonly [string, string]): boolean => isFixedRowColumnAt(`${before}${from}`, before.length);

/** The text of each span `decisionSpans` holds in `formula`, in order. */
const spanTexts = (formula: string): string[] => decisionSpans(formula, decisionReader(["S"])).map(({ start, end }) => formula.slice(start, end));

/** What `formula` answers below `rows` while RAND answers DRAWS in turn, and how many draws it took. */
const drawnBelow = (rows: readonly (readonly number[])[], formula: string): { answer: CellValue; draws: number } =>
  withScriptedDraws(DRAWS, () => {
    const data = [...rows.map((row) => row.map((v) => ({ v }))), [{ v: formula }]];
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
    return sheet?.data[rows.length]?.[0] ?? null;
  });

describe("isFixedRowColumnAt", () => {
  it("is the column of a fixed-row cell, `$` before the column allowed", () => {
    const cases: [string, string][] = [
      ["", "A$1"],
      ["", "LET$1"],
      ["1+", "lhs$9"],
      ["$", "A$1"],
      ["1+$", "LET$1)"],
      ["S!$", "A$1"],
      ["B1:$", "A$2"],
      ["$", "A$1.:A2"],
    ];
    cases.forEach((parts) => assert.equal(columnAfter(parts), true, parts.join("")));
  });

  it("is not a run continuing a word, a doubled `$`, a relative row, or a cell past the grid", () => {
    const cases: [string, string][] = [
      ["", "LET"],
      ["", "LET1"],
      ["$", "LET1"],
      ["$", "A"],
      ["$$", "A$1"],
      ["x$", "A$1"],
      ["1$", "A$1"],
      ["\\$", "A$1"],
      ["$", "A$1x"],
      ["$", "A$0"],
      ["$", "XFE$1"],
      ["$", "rate$1"],
      ["", "$A$1"],
    ];
    cases.forEach((parts) => assert.equal(columnAfter(parts), false, parts.join("")));
  });

  it("leaves out only the runs that start such a column", () => {
    assert.deepEqual(runsOutsideFixedRowCells(/LET/gi, "LET$1+$let$2+LET+LET1"), ["LET", "LET"]);
    assert.deepEqual(runsOutsideFixedRowCells(/[A-Z]+/gi, "A$1:$B$2"), []);
  });
});

describe("a fixed-row cell spelled as LET, a sampler or an earlier LET name", () => {
  it("binds a LAMBDA's drawing argument once, as the cell written with a relative row", () => {
    ["LET$1", "$LET$1", "let$1"].forEach((cell) => {
      assert.deepEqual(drawnBelow([], `=LAMBDA(x,x+x+${cell})(RAND())`), { answer: 0.6, draws: 1 }, cell);
    });
  });

  it("holds a LET's drawn decision once beside a union", () => {
    ["LHS$1", "$LHS$1"].forEach((cell) => {
      assert.deepEqual(drawnBelow([], `=SUM(LET(v,RANDBETWEEN(1,1+${cell}),IF(TRUE,v,(A1,B1))))`), { answer: 1, draws: 1 }, cell);
    });
  });

  it("holds a LET's leading draw once where a later binding reads it", () => {
    ["A$1", "$A$1", "S!A$1", "A$1:A$2", "S!$A$1"].forEach((reference) => {
      const formula = `=SUM(LET(a,B1,r,${reference},v,RAND(),IF(TRUE,v,(A1,B1))))`;
      assert.deepEqual(drawnBelow(GRID, formula), { answer: 0.3, draws: 1 }, reference);
    });
  });

  it("still declines where a drawing binding reads an earlier name beside such a cell", () => {
    assert.equal(drawnBelow(GRID, "=SUM(LET(a,B1,v,RANDBETWEEN(1,A$1+a),IF(TRUE,v,(A1,B1))))").draws, 2);
    assert.equal(drawnBelow(GRID, "=SUM(LET(a,B1,v,RANDBETWEEN(1,A$1+2),IF(TRUE,v,(A1,B1))))").draws, 1);
  });

  it("holds the decisions and leading draw the relative-row form holds, where the sampler named holds fewer", () => {
    ["SUM(RAND(),IF(RAND()<0.5,A1,A2),#)", "SUM(ISBLANK(IF(RAND()<2,A11,NOW())),#)"].forEach((shape) => {
      const [fixed, relative, named] = ["LHS$1", "LHS1", "LHS"].map((cell) => spanTexts(shape.replace("#", cell)));
      assert.deepEqual(fixed, relative, shape);
      assert.ok((named?.length ?? 0) < (relative?.length ?? 0), shape);
    });
  });
});

const randomCase = (random: Random, text: string): string => (random() < 0.5 ? text.toLowerCase() : text);
const randomRow = (random: Random): number => 1 + Math.floor(random() * EXCEL_ROWS);
const TEMPLATES = [
  (cell: string): string => `=LAMBDA(x,x+x+${cell})(RAND())`,
  (cell: string): string => `=SUM(LET(v,RANDBETWEEN(1,1+${cell}),IF(TRUE,v,(A1,B1))))`,
  (cell: string): string => `=SUM(LET(lhs,B1,let,B2,r,${cell},v,RAND(),IF(TRUE,v,(A1,B1))))`,
];

describe("a fixed-row cell spelled as LET or a sampler, generated", () => {
  const seed = Number(process.env["FIXED_ROW_DRAW_SEED"] ?? Date.now() % 1_000_000);
  const trials = 200;

  it(`answers and draws as the cell written with a relative row (seed ${seed})`, () => {
    forTrials(seed, trials, (random) => {
      const [column, row, template] = [randomCase(random, pick(random, ["LET", "LHS"])), randomRow(random), pick(random, TEMPLATES)];
      const fixed = template(`${random() < 0.5 ? "$" : ""}${column}$${row}`);
      assert.deepEqual(drawnBelow(GRID, fixed), drawnBelow(GRID, template(`${column}${row}`)), `seed ${seed}: ${fixed}`);
    });
  });
});
