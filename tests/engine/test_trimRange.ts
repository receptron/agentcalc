// TRIMRANGE: the pure rule over generated grids in both directions, and the answers Excel recorded.
// Recorded answers: formulon's oracle tests (libraz/formulon, Apache-2.0,
// tests/oracle/targets/mac-365-en_US/golden/{dynamic_array_reshape,shape,argument_shapes_batch8}.golden.json,
// Excel 365 for Mac) and IronCalc's xlsx/tests/calc_tests/LOOKUP_AND_REFERENCE/TRIMRANGE.xlsx
// (saved by Excel, its cached values). Rerun the property with TRIMRANGE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { RangeBounds } from "../../src/engine/formulaRefs.ts";
import { trimModeOf, trimmedBounds, type TrimMode } from "../../src/engine/trimRange.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

type Placed = Readonly<Record<string, string | number>>;

const COLUMN_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const SHEET_ROWS = 25;
const SHEET_COLUMNS = 12;

/** The grid a sheet holding `placed` (cell → value) and `formula` at `at` calculates to. */
function calculated(placed: Placed, formula: string, at: string): CellValue[][] {
  const data = Array.from({ length: SHEET_ROWS }, () => Array.from({ length: SHEET_COLUMNS }, (): { v: string | number | null } => ({ v: null })));
  const put = (ref: string, value: string | number): void => {
    const col = COLUMN_LETTERS.indexOf(ref.charAt(0));
    const row = Number(ref.slice(1)) - 1;
    const line = data[row];
    if (line === undefined || col < 0) throw new Error(`no cell ${ref} in the test sheet`);
    line[col] = { v: value };
  };
  Object.entries(placed).forEach(([ref, value]) => put(ref, value));
  put(at, formula);
  return new SpreadsheetEngine().calculate({ name: "S", data }).data;
}

/** The `rows` × `columns` block the formula at `at` answers, from its own cell. */
function answered(placed: Placed, formula: string, rows: number, columns: number, at = "K1"): CellValue[][] {
  const grid = calculated(placed, formula, at);
  const [col, row] = [COLUMN_LETTERS.indexOf(at.charAt(0)), Number(at.slice(1)) - 1];
  return Array.from({ length: rows }, (_, r) => Array.from({ length: columns }, (_c, c) => grid[row + r]?.[col + c] ?? null));
}

/** What the formula at K1 answers in its own cell. */
const single = (placed: Placed, formula: string): CellValue => answered(placed, formula, 1, 1)[0]?.[0] ?? null;

// A blank cell TRIMRANGE spills shows as 0, in Excel and here.
const SHOWN_BLANK = 0;

describe("answers Excel recorded", () => {
  const block: Placed = { B2: 1, C2: 2, B3: 3, C3: 4 };
  it("both edges trimmed by default", () =>
    assert.deepEqual(answered(block, "=TRIMRANGE(A1:D5)", 2, 2), [
      [1, 2],
      [3, 4],
    ]));
  it("trim_rows 0 keeps every row, columns still trimmed", () =>
    assert.deepEqual(answered(block, "=TRIMRANGE(A1:D5, 0)", 5, 2), [
      [SHOWN_BLANK, SHOWN_BLANK],
      [1, 2],
      [3, 4],
      [SHOWN_BLANK, SHOWN_BLANK],
      [SHOWN_BLANK, SHOWN_BLANK],
    ]));
  it("trim_rows 1 trims the leading rows only", () => assert.equal(single(block, "=ROWS(TRIMRANGE(A1:D5, 1))"), 4));
  it("trim_rows 2 trims the trailing rows only", () => assert.equal(single(block, "=ROWS(TRIMRANGE(A1:D5, 2))"), 3));
  it("a mode outside 0 to 3 is #VALUE!", () => assert.equal(single({ A1: 1, A2: 2, A3: 3 }, "=TRIMRANGE(A1:A3, 4)"), "#VALUE!"));
  it("an error where the range is read is the answer", () => assert.equal(single({}, "=TRIMRANGE(1/0)"), "#DIV/0!"));
  it("an empty range is #REF!", () => {
    assert.equal(single({}, "=TRIMRANGE(A1:A3)"), "#REF!");
    assert.equal(single({}, "=TRIMRANGE(A1:A10)"), "#REF!");
  });
  it("a blank inside is kept, and read as a reference reads it", () => {
    const placed: Placed = { A1: 1, A3: 2 };
    assert.deepEqual(answered(placed, "=TRIMRANGE(A1:A3)", 3, 1), [[1], [SHOWN_BLANK], [2]]);
    assert.equal(single(placed, "=COUNT(TRIMRANGE(A1:A3))"), 2);
    assert.equal(single(placed, "=COUNTA(TRIMRANGE(A1:A3))"), 2);
  });
  it("an error inside is kept", () =>
    assert.deepEqual(answered({ B2: 1, C2: 2, B3: 3, C3: "=NA()" }, "=TRIMRANGE(A1:D5)", 2, 2), [
      [1, 2],
      [3, "#N/A"],
    ]));
  it("ROWS of a trimmed column", () => {
    assert.equal(single({ A1: 1, A2: 2, A3: 3 }, "=ROWS(TRIMRANGE(A1:A10))"), 3);
    assert.equal(single({ A2: 1, A3: 2 }, "=ROWS(TRIMRANGE(A1:A10,2))"), 3);
    assert.equal(single({ A2: 1, A3: 2 }, "=ROWS(TRIMRANGE(A1:A10,0))"), 10);
  });
  it("IronCalc's workbook: a block with gaps and text", () => {
    const placed: Placed = { A3: 1, B3: 2, A4: 3, B5: 4, A7: 7, B9: "Hola" };
    assert.deepEqual(answered(placed, "=TRIMRANGE(A3:C22)", 7, 2, "E3"), [
      [1, 2],
      [3, SHOWN_BLANK],
      [SHOWN_BLANK, 4],
      [SHOWN_BLANK, SHOWN_BLANK],
      [7, SHOWN_BLANK],
      [SHOWN_BLANK, SHOWN_BLANK],
      [SHOWN_BLANK, "Hola"],
    ]);
  });
  it("IronCalc's workbook: a whole column", () => assert.deepEqual(answered({ H3: 1, H4: 2, H5: 3 }, "=TRIMRANGE(H:H)", 3, 1, "J3"), [[1], [2], [3]]));
});

describe("a reference, wherever one is read", () => {
  const column: Placed = { B2: 2, B4: 3 };
  it("ISREF, ROW and ROWS read it as the trimmed range", () => {
    assert.equal(single(column, "=ISREF(TRIMRANGE(B1:B6))"), true);
    assert.equal(single(column, "=ROW(TRIMRANGE(B1:B6))"), 2);
    assert.equal(single(column, "=ROWS(TRIMRANGE(B1:B6))"), 3);
  });
  it("through LET, CHOOSE and IF", () => {
    assert.equal(single(column, "=LET(x,TRIMRANGE(B1:B6),ROWS(x))"), 3);
    assert.equal(single(column, "=ROWS(CHOOSE(1,TRIMRANGE(B1:B6)))"), 3);
    assert.equal(single(column, "=COUNTBLANK(IF(TRUE,TRIMRANGE(B1:B6)))"), 1);
  });
  it('a formula cell is never empty, a formula answering "" included', () => assert.equal(single({ B1: '=""', B2: 2 }, "=ROWS(TRIMRANGE(B1:B6))"), 2));
  it("the cells a table spills into are held", () => assert.equal(single({ B1: "=SEQUENCE(3)" }, "=ROWS(TRIMRANGE(B1:B9))"), 3));
  it("reached through LET or IF, a blank spills as the written range spills it, OFFSET's included", () => {
    const placed: Placed = { B1: 1, B3: 2 };
    ["=TRIMRANGE(B1:B3)", "=TRIMRANGE(LET(x,B1:B3,x))", "=TRIMRANGE(IF(TRUE,B1:B3))", "=OFFSET(B1:B3,0,0)", "=OFFSET(LET(x,B1:B3,x),0,0)"].forEach((formula) =>
      assert.deepEqual(answered(placed, formula, 3, 1), [[1], [SHOWN_BLANK], [2]], formula),
    );
  });
  it("a missing sheet is #REF!", () => assert.equal(single({}, "=TRIMRANGE(Nope!A1:A3)"), "#REF!"));
  it("followed through LET, IF and INDEX where ROWS reads it", () =>
    ["=ROWS(TRIMRANGE(LET(x,B1:B6,x)))", "=ROWS(TRIMRANGE(IF(TRUE,B1:B6)))", "=ROWS(TRIMRANGE(INDEX(B1:B6,0,1)))"].forEach((formula) =>
      assert.equal(single(column, formula), 3, formula),
    ));
  it("a mode is read by its whole part, and text is #VALUE!", () => {
    assert.equal(single(column, "=ROWS(TRIMRANGE(B1:B6,1.9))"), 5);
    assert.equal(single(column, "=TRIMRANGE(B1:B6,-1)"), "#VALUE!");
    assert.equal(single(column, '=TRIMRANGE(B1:B6,"x")'), "#VALUE!");
  });
});

// Microsoft's page: "The range (or array) to be trimmed"; IronCalc reads the argument as an array too.
describe("an array", () => {
  it("is answered as it is, holding no blank", () => {
    assert.deepEqual(answered({}, "=TRIMRANGE({1,2;3,4})", 2, 2), [
      [1, 2],
      [3, 4],
    ]);
    assert.equal(single({}, "=ROWS(TRIMRANGE(SEQUENCE(3)))"), 3);
    assert.equal(single({}, "=TRIMRANGE(5)"), 5);
  });
  it("its trim modes are read all the same", () => assert.equal(single({}, "=TRIMRANGE({1,2},4)"), "#VALUE!"));
});

const MODES: readonly TrimMode[] = [0, 1, 2, 3];

describe("a whole column or row", () => {
  it("keeps the grid's end at an edge it does not trim, where its size is read", () => {
    assert.equal(single({ B2: 1, B3: 2 }, "=ROWS(TRIMRANGE(B:B,1))"), 1048575);
    assert.equal(single({ B2: 1, B3: 2 }, "=ROWS(TRIMRANGE(B:B,0))"), 1048576);
    assert.equal(single({ B2: 1, B3: 2 }, "=ROWS(TRIMRANGE(B:B,2))"), 3);
    assert.equal(single({ C2: 1 }, "=COLUMNS(TRIMRANGE(2:2,1,1))"), 16382);
    assert.equal(single({ B2: 1, B3: 2 }, "=COUNTBLANK(TRIMRANGE(B:B,1))"), 1048573);
  });
  it("reads only its cells where its values are read", () => {
    assert.equal(single({ B2: 1, B3: 2 }, "=SUM(TRIMRANGE(B:B,1))"), 3);
    assert.equal(single({ B2: 1, B3: 2 }, "=COUNTA(TRIMRANGE(B:B,0))"), 2);
  });
});

describe("trimmedBounds within the sheet's data", () => {
  const filled = new Set(["3,1", "4,2"]);
  const isFilled = (row: number, col: number): boolean => filled.has(`${row},${col}`);
  const column: RangeBounds = { sheetPrefix: "", startRow: 1, endRow: 1_048_576, startCol: 1, endCol: 2 };
  const data = { rows: 6, columns: 4 };
  it("scans only the data and keeps the written edges it does not trim", () => {
    assert.deepEqual(trimmedBounds(column, isFilled, [1, 1], data), { ...column, startRow: 3 });
    assert.deepEqual(trimmedBounds(column, isFilled, [2, 0], data), { ...column, endRow: 4 });
    assert.deepEqual(trimmedBounds(column, isFilled, [3, 3], data), { ...column, startRow: 3, endRow: 4 });
    assert.deepEqual(trimmedBounds(column, isFilled, [0, 0], data), column);
  });
  it("finds nothing held past the data or in a sheet without any", () => {
    assert.equal(trimmedBounds({ ...column, startRow: 7 }, isFilled, [1, 1], data), null);
    assert.equal(trimmedBounds({ ...column, startCol: 4, endCol: 9 }, isFilled, [3, 3], data), null);
    assert.equal(trimmedBounds(column, isFilled, [3, 3], { rows: 0, columns: 0 }), null);
  });
  it("answers as the unbounded scan does", () => {
    const small: RangeBounds = { sheetPrefix: "", startRow: 1, endRow: 9, startCol: 0, endCol: 5 };
    MODES.forEach((rowMode) =>
      MODES.forEach((colMode) =>
        assert.deepEqual(trimmedBounds(small, isFilled, [rowMode, colMode], data), trimmedBounds(small, isFilled, [rowMode, colMode])),
      ),
    );
  });
});

describe("trimModeOf", () => {
  it("0 to 3, by the whole part", () => assert.deepEqual([0, 1, 2, 3, 2.9, -0.5].map(trimModeOf), [0, 1, 2, 3, 2, 0]));
  it("anything else is no mode", () => assert.deepEqual([4, -1, 3.5e9, Number.NaN].map(trimModeOf), [null, null, null, null]));
});

/** A small random grid of filled cells, starting at a random place. */
function randomGrid(random: Random): { bounds: RangeBounds; filled: Set<string> } {
  const [rows, cols] = [1 + Math.floor(random() * 6), 1 + Math.floor(random() * 6)];
  const [startRow, startCol] = [1 + Math.floor(random() * 4), Math.floor(random() * 4)];
  const filled = new Set<string>();
  Array.from({ length: rows * cols }).forEach((_, at) => {
    if (random() < 0.25) filled.add(`${startRow + Math.floor(at / cols)},${startCol + (at % cols)}`);
  });
  return { bounds: { sheetPrefix: "", startRow, endRow: startRow + rows - 1, startCol, endCol: startCol + cols - 1 }, filled };
}

const GRIDS = 300;

describe("the rule over generated grids", () => {
  const seed = Number(process.env["TRIMRANGE_SEED"] ?? Math.floor(Math.random() * 1e6));
  it(`keeps every filled cell, trims only empty lines, and only at the edges asked (seed ${seed})`, () => {
    const random = seededRandom(seed);
    Array.from({ length: GRIDS }).forEach(() => {
      const { bounds, filled } = randomGrid(random);
      const isFilled = (row: number, col: number): boolean => filled.has(`${row},${col}`);
      const [rowMode, colMode] = [MODES[Math.floor(random() * 4)] ?? 3, MODES[Math.floor(random() * 4)] ?? 3];
      const trimmed = trimmedBounds(bounds, isFilled, [rowMode, colMode]);
      if (filled.size === 0) return assert.equal(trimmed, null);
      assert.ok(trimmed !== null);
      [...filled].forEach((key) => {
        const [row = 0, col = 0] = key.split(",").map(Number);
        assert.ok(row >= trimmed.startRow && row <= trimmed.endRow && col >= trimmed.startCol && col <= trimmed.endCol, `${key} kept (seed ${seed})`);
      });
      const edges: readonly [number, number, boolean][] = [
        [bounds.startRow, trimmed.startRow, rowMode === 1 || rowMode === 3],
        [bounds.endRow, trimmed.endRow, rowMode === 2 || rowMode === 3],
        [bounds.startCol, trimmed.startCol, colMode === 1 || colMode === 3],
        [bounds.endCol, trimmed.endCol, colMode === 2 || colMode === 3],
      ];
      edges.forEach(([before, after, asked]) => assert.ok(asked || before === after, `an edge not asked for is kept (seed ${seed})`));
      const rowHeld = (row: number): boolean => [...filled].some((key) => key.startsWith(`${row},`));
      const colHeld = (col: number): boolean => [...filled].some((key) => key.endsWith(`,${col}`));
      assert.ok(rowMode === 0 || rowMode === 2 || rowHeld(trimmed.startRow), `a trimmed leading row edge holds something (seed ${seed})`);
      assert.ok(rowMode === 0 || rowMode === 1 || rowHeld(trimmed.endRow), `a trimmed trailing row edge holds something (seed ${seed})`);
      assert.ok(colMode === 0 || colMode === 2 || colHeld(trimmed.startCol), `a trimmed leading column edge holds something (seed ${seed})`);
      assert.ok(colMode === 0 || colMode === 1 || colHeld(trimmed.endCol), `a trimmed trailing column edge holds something (seed ${seed})`);
    });
  });
});
