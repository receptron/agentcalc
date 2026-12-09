// XLOOKUP's arrays must fit (#465): the lookup array is one row or one column, and the return array
// has as many rows as a column lookup array, or as many columns as a row one; otherwise #VALUE!, as
// Microsoft's XLOOKUP page states. Rerun the generated check with XLOOKUP_SHAPE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { xlookupShapeError } from "../../src/engine/functions/xlookupShape.ts";
import { VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { indexToColumn } from "../../src/engine/parser.ts";
import { spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const COLUMN = [
  [1, 10, 100],
  [3, 30, 300],
  [5, 50, 500],
  [7, 70, 700],
  [9, 90, 900],
];

describe("xlookupShapeError", () => {
  it("lets a return array of the lookup array's length through, in rows for a column and columns for a row", () => {
    assert.equal(xlookupShapeError({ rows: 5, cols: 1 }, { rows: 5, cols: 3 }), undefined);
    assert.equal(xlookupShapeError({ rows: 1, cols: 4 }, { rows: 2, cols: 4 }), undefined);
  });

  it("is #VALUE! for a return array of another length, or of the other direction", () => {
    assert.equal(xlookupShapeError({ rows: 5, cols: 1 }, { rows: 4, cols: 1 }), VALUE_ERROR);
    assert.equal(xlookupShapeError({ rows: 3, cols: 1 }, { rows: 1, cols: 3 }), VALUE_ERROR);
    assert.equal(xlookupShapeError({ rows: 1, cols: 3 }, { rows: 3, cols: 1 }), VALUE_ERROR);
  });

  it("is #VALUE! for a lookup array of several rows and several columns", () => {
    assert.equal(xlookupShapeError({ rows: 2, cols: 2 }, { rows: 2, cols: 2 }), VALUE_ERROR);
  });

  it("is #VALUE! for an array with no one shape", () => {
    assert.equal(xlookupShapeError(null, { rows: 2, cols: 1 }), VALUE_ERROR);
    assert.equal(xlookupShapeError({ rows: 2, cols: 1 }, null), VALUE_ERROR);
  });

  it("lets any return array through for a single-cell lookup array", () => {
    [
      { rows: 1, cols: 1 },
      { rows: 3, cols: 1 },
      { rows: 1, cols: 3 },
    ].forEach((result) => assert.equal(xlookupShapeError({ rows: 1, cols: 1 }, result), undefined));
  });
});

describe("XLOOKUP over arrays that do not fit", () => {
  it("is #VALUE! for a return range shorter or longer than the lookup range", () => {
    assert.equal(valueBelow(COLUMN, "=XLOOKUP(5,A1:A5,A1:A4)"), "#VALUE!");
    assert.equal(valueBelow(COLUMN, "=XLOOKUP(5,A1:A5,A1:A6)"), "#VALUE!");
    assert.equal(valueBelow(COLUMN, "=XLOOKUP(5,A1:A5,B1:C4)"), "#VALUE!");
  });

  it("is #VALUE! before any search, so if_not_found does not hide it", () => {
    assert.equal(valueBelow(COLUMN, '=XLOOKUP(99,A1:A5,B1:B4,"none")'), "#VALUE!");
  });

  it("is #VALUE! for a column against a row, a table a formula answers, or one value", () => {
    assert.equal(valueBelow(COLUMN, "=XLOOKUP(3,{1;3;5},{10,30,50})"), "#VALUE!");
    assert.equal(valueBelow(COLUMN, "=XLOOKUP(3,{1,3,5},{10,30})"), "#VALUE!");
    assert.equal(valueBelow(COLUMN, "=XLOOKUP(5,A1:A5,SEQUENCE(4))"), "#VALUE!");
    assert.equal(valueBelow(COLUMN, "=XLOOKUP(5,A1:A5,7)"), "#VALUE!");
  });

  it("is #VALUE! for a union of references in either place", () => {
    assert.equal(valueBelow(COLUMN, "=XLOOKUP(3,(A1:A2,A3),B1:B2)"), "#VALUE!");
    assert.equal(valueBelow(COLUMN, "=XLOOKUP(3,A1:A2,(B1,B2))"), "#VALUE!");
  });

  it("is #VALUE! for a lookup range of several rows and columns", () => {
    assert.equal(valueBelow(COLUMN, "=XLOOKUP(5,A1:B5,C1:C5)"), "#VALUE!");
  });
});

describe("XLOOKUP over arrays that fit", () => {
  it("answers as before", () => {
    assert.equal(valueBelow(COLUMN, "=XLOOKUP(5,A1:A5,B1:B5)"), 50);
    assert.equal(valueBelow(COLUMN, "=XLOOKUP(3,{1,3,5},{10,30,50})"), 30);
    assert.equal(valueBelow(COLUMN, "=XLOOKUP(5,A1:A5,SEQUENCE(5))"), 3);
    assert.equal(valueBelow(COLUMN, '=XLOOKUP(99,A1:A5,B1:B5,"none")'), "none");
    assert.deepEqual(spilledBeside("=XLOOKUP(5,A1:A5,B1:C5)", COLUMN), [[50, 500]]);
  });

  it("with a single-cell lookup range, as before", () => {
    assert.equal(valueBelow(COLUMN, "=XLOOKUP(1,A1,B1)"), 10);
    assert.equal(valueBelow(COLUMN, "=XLOOKUP(1,A1,B1:B2)"), 10);
  });
});

const baseSeed = Number(process.env["XLOOKUP_SHAPE_SEED"] ?? Date.now() % 1_000_000);
const SIZE_LIMIT = 4;
const RESULT_CORNER = SIZE_LIMIT;
const GRID_SIZE = SIZE_LIMIT * 2;
const ROW_STEP = 100;
/** Every cell a different number, so the cell XLOOKUP answers from is known by its value. */
const cellNumber = (row: number, col: number): number => row * ROW_STEP + col;
const GRID = Array.from({ length: GRID_SIZE }, (_, row) => Array.from({ length: GRID_SIZE }, (_cell, col) => cellNumber(row, col)));

const sizeFrom = (random: () => number): number => 1 + Math.floor(random() * SIZE_LIMIT);
const range = (top: number, left: number, rows: number, cols: number): string =>
  `${indexToColumn(left)}${top + 1}:${indexToColumn(left + cols - 1)}${top + rows}`;

interface Case {
  alongRow: boolean;
  length: number;
  position: number;
  resultRows: number;
  resultCols: number;
}

function generatedCase(random: () => number): Case {
  const length = sizeFrom(random);
  return { alongRow: random() < 0.5, length, position: Math.floor(random() * length), resultRows: sizeFrom(random), resultCols: sizeFrom(random) };
}

/** What the case should answer, worked out from the grid: #VALUE! when the shapes do not fit, else the
 *  first cell of the return array's line at the match. */
function expectedAnswer({ alongRow, length, position, resultRows, resultCols }: Case): number | string {
  const fits = length === 1 || (alongRow ? resultCols === length : resultRows === length);
  if (!fits) return "#VALUE!";
  return alongRow ? cellNumber(RESULT_CORNER, RESULT_CORNER + position) : cellNumber(RESULT_CORNER + position, RESULT_CORNER);
}

function formulaFor({ alongRow, length, position, resultRows, resultCols }: Case): string {
  const lookup = alongRow ? range(0, 0, 1, length) : range(0, 0, length, 1);
  const wanted = alongRow ? cellNumber(0, position) : cellNumber(position, 0);
  return `=XLOOKUP(${wanted},${lookup},${range(RESULT_CORNER, RESULT_CORNER, resultRows, resultCols)})`;
}

describe(`XLOOKUP over generated shapes (seed ${baseSeed})`, () => {
  it("is #VALUE! exactly when the shapes do not fit, and otherwise answers from the matching line", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 150 }).forEach(() => {
      const shape = generatedCase(random);
      const formula = formulaFor(shape);
      assert.equal(valueBelow(GRID, formula), expectedAnswer(shape), `seed ${baseSeed}: ${formula}`);
    });
  });
});
