// A blank cell read into an array stays a blank element (#832): COUNT skips it, AND skips it, ISBLANK of it is
// TRUE, and every other reader, and a spill, reads it as 0. The generated check: over sheets of blanks, empty
// text, numbers, text, logicals and errors, SORT and EXPAND's tables never spill a blank element, COUNT and
// ISBLANK tell its places, and SUM reads it as 0. Rerun with BLANK_ELEMENT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { inspect } from "node:util";
import { BLANK_ELEMENT, blankElementRows, blankElementsAsZero, blankElementsPlaced, isBlankElement } from "../../src/engine/blankElement.ts";
import { errorCodeOf, NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { calculateSheet } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

describe("isBlankElement", () => {
  it("is true only for the blank element", () => {
    assert.equal(isBlankElement(BLANK_ELEMENT), true);
    [0, "", " ", false, null, undefined, NA_ERROR, { kind: "blank element" }, []].forEach((value) =>
      assert.equal(isBlankElement(value), false, inspect(value)),
    );
  });
});

describe("blankElementsAsZero", () => {
  it("reads a lone blank element as 0", () => assert.equal(blankElementsAsZero(BLANK_ELEMENT), 0));
  it("leaves every other value as it is", () => [0, "", "a", true, NA_ERROR].forEach((value) => assert.equal(blankElementsAsZero(value), value)));
  it("answers the same table when it holds no blank element", () => {
    const table: CellValue[][] = [
      [1, ""],
      [NA_ERROR, false],
    ];
    assert.equal(blankElementsAsZero(table), table);
  });
  it("answers a copy with each blank element as 0, the table untouched", () => {
    const table: CellValue[][] = [[1, BLANK_ELEMENT], [BLANK_ELEMENT], []];
    assert.deepEqual(blankElementsAsZero(table), [[1, 0], [0], []]);
    assert.equal(table[0]?.[1], BLANK_ELEMENT);
  });
  it("answers an empty table as it is", () => {
    const empty: CellValue[][] = [];
    assert.equal(blankElementsAsZero(empty), empty);
  });
});

describe("blankElementsPlaced", () => {
  it("puts a blank element at each marked place", () => {
    assert.deepEqual(
      blankElementsPlaced(
        [
          [1, 0],
          [0, "a"],
        ],
        [[false, true], [true]],
      ),
      [
        [1, BLANK_ELEMENT],
        [BLANK_ELEMENT, "a"],
      ],
    );
  });
  it("answers the same table when nothing is marked", () => {
    const table: CellValue[][] = [[0], [0]];
    assert.equal(blankElementsPlaced(table, []), table);
    assert.equal(blankElementsPlaced(table, [[false], [false]]), table);
  });
  it("ignores marks past the table", () => assert.deepEqual(blankElementsPlaced([[0]], [[false, true], [true]]), [[0]]));
});

describe("blankElementRows", () => {
  it("marks the blank elements row by row", () => assert.deepEqual(blankElementRows([[BLANK_ELEMENT, 0], [""]]), [[true, false], [false]]));
  it("marks nothing in an empty table", () => assert.deepEqual(blankElementRows([]), []));
});

describe("blank array elements, against Excel's recorded answers", () => {
  recordedCases("blank-array-element-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

// ---- generated: a column of mixed cells, the tables SORT and EXPAND answer over it ----

type Written = string | number | boolean;
const WRITTEN: Written[] = ["", "", "", '=""', 0, 1, 2, -3, 2.5, "a", true, false, "=NA()", "=1/0"];
const ROWS = 5;
const SHEETS = 60;
const FORMULA_ROW = ROWS + 1;
const SPILL_HEIGHT = ROWS;
const SPILL_WIDTH = 4;
const PADDING = 4;

/** A table over the column, with the places of its blank elements given the column as written. */
interface GeneratedTable {
  text: string;
  height: number;
  width: number;
  isBlankAt: (column: readonly Written[], row: number, col: number) => boolean;
}

const blanksIn = (column: readonly Written[]): number => column.filter((written) => written === "").length;

const TABLES: GeneratedTable[] = [
  { text: `SORT(A1:A${ROWS})`, height: ROWS, width: 1, isBlankAt: (column, row) => row >= ROWS - blanksIn(column) },
  { text: `SORT(A1:A${ROWS},1,-1)`, height: ROWS, width: 1, isBlankAt: (column, row) => row >= ROWS - blanksIn(column) },
  { text: `TAKE(SORT(A1:A${ROWS}),${ROWS})`, height: ROWS, width: 1, isBlankAt: (column, row) => row >= ROWS - blanksIn(column) },
  { text: "EXPAND({1;2},3,2,)", height: 3, width: 2, isBlankAt: (_column, row, col) => row >= 2 || col >= 1 },
  { text: `EXPAND(A1:A2,4,2,A${ROWS + PADDING})`, height: 4, width: 2, isBlankAt: (_column, row, col) => row >= 2 || col >= 1 },
  { text: "HSTACK(EXPAND({1},2,1,),{2;3})", height: 2, width: 2, isBlankAt: (_column, row, col) => row === 1 && col === 0 },
];

const generatedColumn = (random: Random): Written[] => Array.from({ length: ROWS }, () => pick(random, WRITTEN));

/** What each formula answers beside the column: its anchor cell and the cells it spills over. */
function calculated(column: readonly Written[], formulas: readonly string[]): CellValue[][][] {
  const width = formulas.length * SPILL_WIDTH;
  const data = Array.from({ length: FORMULA_ROW + SPILL_HEIGHT + PADDING }, (_, row) =>
    Array.from({ length: width + 1 }, (_cell, col) => ({ v: col === 0 ? (column[row] ?? "") : "" })),
  );
  formulas.forEach((formula, index) => {
    const anchor = data[FORMULA_ROW]?.[1 + index * SPILL_WIDTH];
    if (anchor) anchor.v = formula;
  });
  const sheet = calculateSheet({ name: "S", data }, undefined, { skipFormatting: true }).data;
  return formulas.map((_, index) =>
    Array.from({ length: SPILL_HEIGHT }, (_row, row) =>
      Array.from({ length: SPILL_WIDTH }, (_cell, col) => sheet[FORMULA_ROW + row]?.[1 + index * SPILL_WIDTH + col] ?? ""),
    ),
  );
}

const placesOf = ({ height, width }: GeneratedTable): [number, number][] =>
  Array.from({ length: height * width }, (_, place) => [Math.floor(place / width), place % width]);

/** The checks one table makes over one column, each a formula and what it must answer. */
function checks(table: GeneratedTable, column: readonly Written[], spill: CellValue[][]): { formula: string; expected: CellValue }[] {
  const places = placesOf(table);
  const shown = places.map(([row, col]) => spill[row]?.[col] ?? "");
  const numbers = shown.filter((value): value is number => typeof value === "number");
  const blanks = places.filter(([row, col]) => table.isBlankAt(column, row, col));
  return [
    { formula: `=COUNT(${table.text})`, expected: numbers.length - blanks.length },
    ...(shown.some((value) => errorCodeOf(value) !== null)
      ? []
      : [{ formula: `=SUM(${table.text})`, expected: numbers.reduce((sum, value) => sum + value, 0) }]),
    ...places.map(([row, col]) => ({ formula: `=ISBLANK(INDEX(${table.text},${row + 1},${col + 1}))`, expected: table.isBlankAt(column, row, col) })),
  ];
}

describe("blank elements over generated columns", () => {
  const seed = Number(process.env["BLANK_ELEMENT_SEED"] ?? Date.now() % 1_000_000);
  it(`spill as 0, COUNT and ISBLANK tell them, SUM reads them as 0 (seed ${seed})`, () => {
    const random = seededRandom(seed);
    Array.from({ length: SHEETS }).forEach(() => {
      const column = generatedColumn(random);
      const label = `${JSON.stringify(column)} (seed ${seed})`;
      const spills = calculated(
        column,
        TABLES.map(({ text }) => `=${text}`),
      );
      spills.forEach((spill) => assert.ok(!spill.flat().some(isBlankElement), `a blank element spilled over ${label}`));
      const cases = TABLES.flatMap((table, index) => checks(table, column, spills[index] ?? []));
      const answers = calculated(
        column,
        cases.map(({ formula }) => formula),
      );
      cases.forEach(({ formula, expected }, index) => assert.deepEqual(answers[index]?.[0]?.[0], expected, `${formula} over ${label}`));
    });
  });
});
