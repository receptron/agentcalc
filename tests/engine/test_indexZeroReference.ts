// INDEX with a row or column of 0 answers the reference of what it picks, for a function that reads
// the reference itself (#501). Rerun the generated check with INDEX_ZERO_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const ROWS = 6;
const COLUMN_LETTERS = ["A", "B", "C", "D"];

/** A sheet of numbers, text, an empty cell and a formula, so each reader has something to tell apart. */
const sheetCells = (): { v: string | number }[][] =>
  Array.from({ length: ROWS }, (_, row) =>
    COLUMN_LETTERS.map((_letter, col) => ({ v: row === 2 && col === 1 ? "" : row === 4 ? `=${col + 1}*2` : col === 3 ? "t" : row * 10 + col })),
  );

/** What `formula` answers in E1 of sheet S, a sheet Data beside it holding the same cells. */
function answer(formula: string): CellValue {
  const own = sheetCells().map((row, at) => row.concat({ v: at === 0 ? formula : "" }));
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([
    { name: "S", data: own },
    { name: "Data", data: sheetCells() },
  ]);
  return sheet?.data[0]?.[COLUMN_LETTERS.length] ?? "";
}

describe("INDEX with a 0 answers the rectangle it picks", () => {
  it("the issue's formulas verbatim", () => {
    assert.equal(answer("=ISREF(INDEX(B2:B4,0,0))"), true);
    assert.equal(answer("=ROW(INDEX(B2:B4,0,0))"), 2);
    assert.equal(answer("=COLUMN(INDEX(A1:A3,0,0))"), 1);
    assert.equal(answer('=CELL("address",INDEX(A2:B3,0,0))'), "$A$2");
  });

  it("a whole row, a whole column, on another sheet, through IF, CHOOSE and LET", () => {
    assert.equal(answer("=ROW(INDEX(A1:B3,2,0))"), 2);
    assert.equal(answer("=COLUMN(INDEX(A1:B3,0,2))"), 2);
    assert.equal(answer("=ISREF(INDEX(B2:B4,0))"), true);
    assert.equal(answer('=CELL("address",INDEX(Data!A1:C3,0,3))'), "Data!$C$1");
    assert.equal(answer("=ROW(IF(TRUE,INDEX(A1:B3,3,0)))"), 3);
    assert.equal(answer("=COLUMN(CHOOSE(2,A1,INDEX(A1:D3,0,4)))"), 4);
    assert.equal(answer("=LET(x,INDEX(A1:B3,0,2),ISREF(x))"), true);
  });

  it("a position past the area is still #REF!, and a range end is read as before", () => {
    assert.equal(answer("=ROW(INDEX(A1:B3,4,0))"), "#REF!");
    assert.equal(answer("=ISREF(INDEX(A1:B3,0,3))"), false);
    assert.equal(answer("=SUM(A1:INDEX(A1:A3,2))"), answer("=SUM(A1:A2)"));
  });
});

const baseSeed = Number(process.env["INDEX_ZERO_SEED"] ?? Date.now() % 1_000_000);
const READERS = [
  "ROW(#)",
  "COLUMN(#)",
  "ROWS(#)",
  "COLUMNS(#)",
  "ISREF(#)",
  'CELL("address",#)',
  'CELL("row",#)',
  "ISFORMULA(#)",
  "FORMULATEXT(#)",
  "SHEET(#)",
  "SUM(#)",
  "LET(x,#,ROW(x))",
  "ROW(IF(TRUE,#))",
];

describe(`each reference reader over INDEX with a 0 (seed ${baseSeed})`, () => {
  it("answers what it answers for the rectangle written", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 200 }).forEach(() => {
      const [top, left] = [1 + Math.floor(random() * ROWS), Math.floor(random() * COLUMN_LETTERS.length)];
      const [bottom, right] = [top + Math.floor(random() * (ROWS - top + 1)), left + Math.floor(random() * (COLUMN_LETTERS.length - left))];
      const sheet = pick(random, ["", "Data!"]);
      const cell = (row: number, col: number): string => `${COLUMN_LETTERS[col] ?? "A"}${row}`;
      const row = pick(random, [0, 1 + Math.floor(random() * (bottom - top + 1))]);
      const column = row === 0 ? Math.floor(random() * (right - left + 2)) : 0;
      const [firstRow, lastRow] = row === 0 ? [top, bottom] : [top + row - 1, top + row - 1];
      const [firstColumn, lastColumn] = column === 0 ? [left, right] : [left + column - 1, left + column - 1];
      const written = `${sheet}${cell(firstRow, firstColumn)}:${cell(lastRow, lastColumn)}`;
      const call = `INDEX(${sheet}${cell(top, left)}:${cell(bottom, right)},${row},${column})`;
      const reader = pick(random, READERS);
      assert.deepEqual(answer(`=${reader.replace("#", call)}`), answer(`=${reader.replace("#", written)}`), `seed ${baseSeed}: ${reader.replace("#", call)}`);
    });
  });
});
