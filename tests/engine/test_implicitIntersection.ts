// The implicit intersection operator `@` and SINGLE: the pure rule over generated areas and cells in
// both directions, the written rule, and the answers Excel recorded. Recorded answers: formulon's
// oracle tests (libraz/formulon, Apache-2.0,
// tests/oracle/targets/mac-365-en_US/golden/implicit_intersection.golden.json, Excel 365 for Mac, the
// formula at Z1). Rerun the properties with INTERSECTION_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { intersectionCell, withIntersectionsResolved, type Rectangle } from "../../src/engine/implicitIntersection.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { expression } from "./formulaGenerator.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

type Placed = Readonly<Record<string, string | number>>;

const COLUMN_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const SHEET_ROWS = 12;
const SHEET_COLUMNS = 26;
const SEED = Number(process.env["INTERSECTION_SEED"] ?? Date.now() % 100000);
const GENERATED_CASES = 500;
const SPAN = 8;
const Z1 = { row: 0, col: 25 };

const position = (ref: string): { row: number; col: number } => ({ row: Number(ref.slice(1)) - 1, col: COLUMN_LETTERS.indexOf(ref.charAt(0)) });

/** What the formula at `at` answers in its own cell, on a sheet holding `placed`. */
function answer(placed: Placed, formula: string, at = "Z1"): CellValue {
  const data = Array.from({ length: SHEET_ROWS }, () => Array.from({ length: SHEET_COLUMNS }, (): { v: string | number | null } => ({ v: null })));
  Object.entries({ ...placed, [at]: formula }).forEach(([ref, value]) => {
    const { row, col } = position(ref);
    const line = data[row];
    if (line === undefined || col < 0) throw new Error(`no cell ${ref} in the test sheet`);
    line[col] = { v: value };
  });
  const grid = new SpreadsheetEngine().calculate({ name: "S", data }).data;
  const { row, col } = position(at);
  return grid[row]?.[col] ?? null;
}

const randomArea = (random: Random): Rectangle => {
  const [rowA, rowB, colA, colB] = Array.from({ length: 4 }, () => Math.floor(random() * SPAN));
  return {
    startRow: 1 + Math.min(rowA ?? 0, rowB ?? 0),
    endRow: 1 + Math.max(rowA ?? 0, rowB ?? 0),
    startCol: Math.min(colA ?? 0, colB ?? 0),
    endCol: Math.max(colA ?? 0, colB ?? 0),
  };
};

describe("intersectionCell", () => {
  it(`picks a cell of the area lining up with the formula's, or none (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const area = randomArea(random);
      const cell = { row: Math.floor(random() * SPAN), col: Math.floor(random() * SPAN) };
      const picked = intersectionCell(area, cell);
      const rowLines = area.startRow === area.endRow || (cell.row + 1 >= area.startRow && cell.row + 1 <= area.endRow);
      const colLines = area.startCol === area.endCol || (cell.col >= area.startCol && cell.col <= area.endCol);
      assert.equal(picked !== null, rowLines && colLines, JSON.stringify({ area, cell }));
      if (picked === null) return;
      assert.ok(picked.row >= area.startRow && picked.row <= area.endRow && picked.col >= area.startCol && picked.col <= area.endCol);
      if (area.startRow !== area.endRow) assert.equal(picked.row, cell.row + 1);
      if (area.startCol !== area.endCol) assert.equal(picked.col, cell.col);
    });
  });
  it("one cell is itself wherever the formula is", () =>
    assert.deepEqual(intersectionCell({ startRow: 3, endRow: 3, startCol: 2, endCol: 2 }, { row: 9, col: 9 }), { row: 3, col: 2 }));
  it("a range without a formula cell to line up with is none", () =>
    assert.equal(intersectionCell({ startRow: 1, endRow: 5, startCol: 0, endCol: 0 }, undefined), null));
});

describe("withIntersectionsResolved", () => {
  const at = { row: 2, col: 3 };
  const cases: [string, string][] = [
    ["@A1:A5", "A3"],
    ["@A1:A2", "#VALUE!"],
    ["@B1:F1", "D1"],
    ["@A:A", "A3"],
    ["@3:3", "D3"],
    ["@$A$1:$A$9", "A3"],
    ["@Sheet2!A1:A5", "Sheet2!A3"],
    ["@'My Sheet'!A:A", "'My Sheet'!A3"],
    ["@(A:A)", "A3"],
    ["@@A1:A5", "A3"],
    ["SUM(@A1:A5,1)", "SUM(A3,1)"],
    ["SINGLE(A:A)", "A3"],
    ["single(A1:A5)", "A3"],
    ["@SEQUENCE(3)", "SINGLE(SEQUENCE(3))"],
    ["@(A1:A5*2)", "SINGLE((A1:A5*2))"],
    ["@x", "SINGLE(x)"],
    ["@5", "5"],
    ['@"a"', '"a"'],
    ["@INDEX(A1:B5,0,@B1:B9)", "SINGLE(INDEX(A1:B5,0,B3))"],
    ["@A1#", "SINGLE(A1#)"],
    ["@-1", "-1"],
    ["@-A1:A5", "-A3"],
    ["@{1,2}", "SINGLE({1,2})"],
    ["@OFFSET(A1,0,0)#*2", "SINGLE(OFFSET(A1,0,0)#)*2"],
  ];
  cases.forEach(([written, read]) => it(`${written} at D3 reads as ${read}`, () => assert.equal(withIntersectionsResolved(written, at), read)));

  const untouched = ['"x@y.com"&A1', "'a@b'!A1", "ISSINGLE(A1)", "SINGLE(1+1)", "SINGLE(SEQUENCE(3))", "A1:A5", ""];
  untouched.forEach((written) => it(`${JSON.stringify(written)} is left as written`, () => assert.equal(withIntersectionsResolved(written, at), written)));

  it(`leaves every generated formula without one as written (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    Array.from({ length: GENERATED_CASES }, () => expression(random)).forEach((formula) =>
      assert.equal(withIntersectionsResolved(formula, at), formula, formula),
    );
  });
});

describe("answers Excel recorded", () => {
  const column = { A1: 42, A2: 99, A3: 100, A4: 101, A5: 102 };
  it("@ of a column range on the formula's row", () => assert.equal(answer(column, "=@A1:A5"), 42));
  it("@ of a column range off the formula's row", () => assert.equal(answer({ A3: 30, A4: 40 }, "=@A3:A8"), "#VALUE!"));
  it("ROUND of @ off the formula's row", () => assert.equal(answer({ A3: 1.234 }, "=ROUND(@A3:A8, 2)"), "#VALUE!"));
  it("@@", () => assert.equal(answer(column, "=@@A1:A5"), 42));
  it("@ then +", () => assert.equal(answer(column, "=@A1:A5+100"), 142));
  it("@ of an area lining up on neither side", () => assert.equal(answer({ A3: 11, B3: 12 }, "=@A3:B8"), "#VALUE!"));
  it("SINGLE of a column range on the row", () => assert.equal(answer(column, "=SINGLE(A1:A5)"), 42));
  it("SINGLE of a column range off the row", () => assert.equal(answer({ A2: 20 }, "=SINGLE(A2:A6)"), "#VALUE!"));
  it("SINGLE of a row range off the column", () => assert.equal(answer({ A1: 1 }, "=SINGLE(A1:E1)"), "#VALUE!"));
  it("SINGLE of an area", () => assert.equal(answer({ A1: 11 }, "=SINGLE(A1:B2)"), "#VALUE!"));
  it("SINGLE of a value", () => assert.equal(answer({}, "=SINGLE(42)"), 42));
  it("@ of a whole column", () => assert.equal(answer({ A1: 42, A2: 99 }, "=@A:A"), 42));
  it("@ of a whole column in brackets", () => assert.equal(answer({ A1: 42, A2: 99 }, "=@(A:A)"), 42));
  it("@ of two whole columns", () => assert.equal(answer({ A1: 42, B1: 43 }, "=@A:B"), "#VALUE!"));
  it("@ of a whole column, its cell blank", () => assert.equal(answer({ A2: 99 }, "=@A:A"), 0));
  it("SINGLE of a whole column", () => assert.equal(answer({ A1: 42, A2: 99 }, "=SINGLE(A:A)"), 42));
  it("ROUND of @ of a whole column", () => assert.equal(answer({ A1: 42.567, A2: 99 }, "=ROUND(@A:A, 2)"), 42.57));
});

describe("past the recorded cases", () => {
  it("a whole column past the sheet's data is a blank", () => assert.equal(answer({ A1: 1 }, "=@A:A", "C9"), 0));
  it("@ of a table is its first value", () => assert.equal(answer({}, "=@SEQUENCE(3)+10"), 11));
  it("@ of a call answering a reference", () => assert.equal(answer({ A1: 5, B1: 7 }, "=@INDEX(A1:B5,0,2)", "Z1"), 7));
  it("@ of a reference IF chooses", () => assert.equal(answer({ A1: 5, A2: 6 }, "=@IF(TRUE,A1:A5)", "Z2"), 6));
  it("does not spill", () => {
    const grid = new SpreadsheetEngine().calculate({
      name: "S",
      data: [
        [{ v: 1 }, { v: "=@A1:A3" }],
        [{ v: 2 }, { v: null }],
        [{ v: 3 }, { v: null }],
      ],
    }).data;
    assert.deepEqual([grid[0]?.[1], grid[1]?.[1]], [1, null]);
  });
  it("reads another sheet's column on the formula's row", () => {
    const main = { name: "S", data: [[{ v: null }], [{ v: "=@Data!B:B*2" }]] };
    const data = {
      name: "Data",
      data: [
        [{ v: null }, { v: 1 }],
        [{ v: null }, { v: 21 }],
      ],
    };
    assert.equal(new SpreadsheetEngine().calculateWorkbook([main, data])[0]?.data[1]?.[0], 42);
  });
  it("@ of a spilled range reference intersects the range the table spilled into", () => {
    const sheet = [
      [{ v: "=SEQUENCE(3)" }, { v: "=@A1#" }, { v: "=SINGLE(A1#)" }],
      [{ v: null }, { v: "=@A1#" }, { v: null }],
      [{ v: null }, { v: null }, { v: null }],
      [{ v: null }, { v: "=@A1#" }, { v: null }],
    ];
    const grid = new SpreadsheetEngine().calculate({ name: "S", data: sheet }).data;
    assert.deepEqual([grid[0]?.[1], grid[0]?.[2], grid[1]?.[1], grid[3]?.[1]], [1, 1, 2, "#VALUE!"]);
  });
  it("@ of a signed value", () => assert.equal(answer({ A1: 4 }, "=@-A1:A3"), -4));
  it("@ of an array constant is its first value", () => assert.equal(answer({}, "=@{7,8}"), 7));
  it("SINGLE of an error is that error", () => assert.equal(answer({}, "=SINGLE(1/0)"), "#DIV/0!"));
});
