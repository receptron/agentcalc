// INDEX with the column left out: a one-row table reads its index as the column, a one-column table
// as the row, and a table of several rows and columns as the row with every column, as Excel does.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { errorCodeOf } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { indexPositions } from "../../src/engine/indexPositions.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("indexPositions", () => {
  it("reads a given column as written, whatever the table's shape", () => {
    assert.deepEqual(indexPositions({ rows: 3, columns: 3 }, 2, 0), { rowNum: 2, colNum: 0 });
    assert.deepEqual(indexPositions({ rows: 1, columns: 3 }, 1, 2), { rowNum: 1, colNum: 2 });
    assert.deepEqual(indexPositions({ rows: 3, columns: 1 }, 2, 1), { rowNum: 2, colNum: 1 });
  });

  it("reads the one index of a one-row table as its column", () => {
    assert.deepEqual(indexPositions({ rows: 1, columns: 3 }, 2, undefined), { rowNum: 1, colNum: 2 });
    assert.deepEqual(indexPositions({ rows: 1, columns: 3 }, 0, undefined), { rowNum: 1, colNum: 0 });
  });

  it("reads the one index of a one-column table, or of one cell, as its row", () => {
    assert.deepEqual(indexPositions({ rows: 3, columns: 1 }, 2, undefined), { rowNum: 2, colNum: 1 });
    assert.deepEqual(indexPositions({ rows: 1, columns: 1 }, 1, undefined), { rowNum: 1, colNum: 1 });
  });

  it("reads the one index of a table of several rows and columns as the row, every column picked", () => {
    assert.deepEqual(indexPositions({ rows: 2, columns: 3 }, 2, undefined), { rowNum: 2, colNum: 0 });
    assert.deepEqual(indexPositions({ rows: 3, columns: 2 }, 0, undefined), { rowNum: 0, colNum: 0 });
  });

  it("passes a position outside the table, or not finite, through for the caller to reject", () => {
    assert.deepEqual(indexPositions({ rows: 2, columns: 2 }, -1, undefined), { rowNum: -1, colNum: 0 });
    assert.deepEqual(indexPositions({ rows: 2, columns: 2 }, 9, undefined), { rowNum: 9, colNum: 0 });
    assert.deepEqual(indexPositions({ rows: 1, columns: 2 }, Number.NaN, undefined), { rowNum: 1, colNum: Number.NaN });
    assert.deepEqual(indexPositions({ rows: 0, columns: 0 }, 1, undefined), { rowNum: 1, colNum: 1 });
  });
});

const GRID = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9],
];
const FORMULA_ROW = 5;
const SHEET_WIDTH = 6;
const SHEET_HEIGHT = 10;

/** What `formula`, written below the 3×3 grid, spills, as text that compares whole. */
function spilled(formula: string): string {
  const data = Array.from({ length: SHEET_HEIGHT }, (_, row) =>
    Array.from({ length: SHEET_WIDTH }, (_cell, col): { v: string | number } => ({ v: GRID[row]?.[col] ?? "" })),
  );
  const cell = data[FORMULA_ROW]?.[0];
  if (cell) cell.v = formula;
  const answered = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data ?? [];
  return JSON.stringify(answered.slice(FORMULA_ROW).map((row: CellValue[]) => row.map((value) => errorCodeOf(value) ?? value)));
}

describe("INDEX with one index on a table of several rows and columns", () => {
  it("spills the whole row, and the whole table for 0", () => {
    assert.equal(spilled("=INDEX(A1:C3,2)"), spilled("=INDEX(A1:C3,2,0)"));
    assert.equal(spilled("=INDEX({1,2;3,4},0)"), spilled("=INDEX({1,2;3,4},0,0)"));
  });

  it("answers the row's reference to the functions that read one", () => {
    assert.equal(spilled("=COLUMNS(INDEX(A1:C3,2))"), spilled("=3"));
    assert.equal(spilled("=ROW(INDEX(A1:C3,2))"), spilled("=2"));
    assert.equal(spilled("=SUM(INDEX(A1:C3,2))"), spilled("=15"));
    assert.equal(spilled("=ISREF(INDEX(A1:C3,2))"), spilled("=TRUE"));
  });

  it("keeps #VALUE! for a negative index and #REF! past the last row", () => {
    assert.equal(spilled("=INDEX(A1:C3,-1)"), spilled("=#VALUE!"));
    assert.equal(spilled("=INDEX(A1:C3,4)"), spilled("=#REF!"));
  });
});

describe("INDEX with one index, against Excel's recorded answers", () => {
  recordedCases("index-one-index-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

// ---- generated: every shape and index form, the one-index call against the call with both written ----

const SHAPES = [1, 2, 3].flatMap((rows) => [1, 2, 3].map((columns) => ({ rows, columns })));
const INDEXES = ["0", "1", "2", "3", "4", "-1", "1.5", '"2"', "TRUE", "1/0"];
const READERS = ["#", "ROW(#)", "ROWS(#)", "COLUMNS(#)", "SUM(#)", "COUNT(#)", "ISREF(#)"];
const LETTERS = ["A", "B", "C"];

const constant = (rows: number, columns: number): string =>
  `{${Array.from({ length: rows }, (_, row) => Array.from({ length: columns }, (_cell, col) => GRID[row]?.[col]).join(",")).join(";")}}`;

/** The table texts of one shape: a range, an array constant and two computed arrays. */
const tablesOf = ({ rows, columns }: { rows: number; columns: number }): string[] => {
  const range = `A1:${LETTERS[columns - 1]}${rows}`;
  return [range, constant(rows, columns), `SEQUENCE(${rows},${columns})`, `(${range})*10`];
};

/** The call a one-index call reads as: the column 0 on several rows and columns, else the line it is. */
function bothWritten(table: string, shape: { rows: number; columns: number }, index: string): string {
  if (shape.rows === 1 && shape.columns > 1) return `INDEX(${table},1,${index})`;
  return `INDEX(${table},${index},${shape.columns > 1 ? 0 : 1})`;
}

describe("INDEX with one index, generated over shapes, index forms and readers", () => {
  it("answers what the call with both positions written answers", () => {
    SHAPES.forEach((shape) =>
      tablesOf(shape).forEach((table) =>
        INDEXES.forEach((index) =>
          READERS.forEach((reader) => {
            const formula = `=${reader.replace("#", `INDEX(${table},${index})`)}`;
            assert.equal(spilled(formula), spilled(`=${reader.replace("#", bothWritten(table, shape, index))}`), formula);
          }),
        ),
      ),
    );
  });
});
