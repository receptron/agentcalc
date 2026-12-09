// OFFSET's reference may be a call answering a reference (INDEX, XLOOKUP, TAKE, DROP, a choosing call,
// LET, OFFSET, INDIRECT): Excel reads it as the reference written in its place, so an offset off the
// sheet is #REF! from it as from the written reference. The generated cases compare OFFSET of a call with
// OFFSET of the reference that call names, worked out here on its own; a failure prints the seed, rerun
// one with OFFSET_CALL_BASE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { offsetBase } from "../../src/engine/offsetBase.ts";
import type { SheetData } from "../../src/engine/index.ts";
import "../../src/engine/functions/index.ts";
import { formulaValuesOn } from "./formulaSheet.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";

const B2 = { sheetPrefix: "", startRow: 2, endRow: 2, startCol: 1, endCol: 1 };

describe("offsetBase", () => {
  it("reads a written reference as it is, the call reading never asked", () => {
    assert.deepEqual(
      offsetBase("B2", () => assert.fail("not asked")),
      B2,
    );
    assert.deepEqual(offsetBase("S2!B2:C3"), { sheetPrefix: "S2!", startRow: 2, endRow: 3, startCol: 1, endCol: 2 });
  });

  it("reads a call as the one reference it answers, or the error it names", () => {
    assert.deepEqual(
      offsetBase("INDEX(B1:B3,2)", () => "B2"),
      B2,
    );
    assert.deepEqual(
      offsetBase("XLOOKUP(9,A1:A3,B1:B3)", () => "#N/A"),
      NA_ERROR,
    );
  });

  it("is null for a value, a union, text naming nothing, and a call when no reading is given", () => {
    assert.equal(
      offsetBase("SUM(B2)", () => null),
      null,
    );
    assert.equal(
      offsetBase("CHOOSE(1,(A1,B2))", () => "(A1,B2)"),
      null,
    );
    assert.equal(offsetBase("(A1,B2)"), null);
    assert.equal(offsetBase("INDEX(B1:B3,2)"), null);
    assert.equal(offsetBase(""), null);
    assert.equal(
      offsetBase("5", () => "5"),
      null,
    );
  });
});

const GRID_ROWS = 6;
const GRID_COLUMNS = 5;
const VALUES: StoredCellValue[] = ["", 1, -2, 0, "x", true, 4.5];

/** Sheet1: column A holds 1 to 6 (XLOOKUP's keys), B to E values drawn by `random`. */
function dataSheet(random: Random): SheetData {
  const data = Array.from({ length: GRID_ROWS }, (_row, row) =>
    Array.from({ length: GRID_COLUMNS }, (_cell, col): { v: StoredCellValue } => ({ v: col === 0 ? row + 1 : pick(random, VALUES) })),
  );
  return { name: "Sheet1", data };
}

const valuesOf = (formulas: string[], data: SheetData): CellValue[] => formulaValuesOn(data, formulas);

describe("OFFSET of a call answering a reference", () => {
  const data: SheetData = {
    name: "Sheet1",
    data: [
      [{ v: 1 }, { v: 1 }, { v: true }],
      [{ v: 2 }, { v: 2 }, { v: 3 }],
      [{ v: 3 }, { v: "" }, { v: 4 }],
    ],
  };
  const pairs: [string, string][] = [
    ["=OFFSET(INDEX(Sheet1!B1:B2,1),1,0)", "=OFFSET(Sheet1!B1,1,0)"],
    ["=OFFSET(INDEX(Sheet1!B1:B2,1),2000000,0)", "=OFFSET(Sheet1!B1,2000000,0)"],
    ["=OFFSET(INDEX(Sheet1!B1:B2,1),0,-5)", "=OFFSET(Sheet1!B1,0,-5)"],
    ["=ROW(OFFSET(INDEX(Sheet1!B1:B3,2),1,0))", "=ROW(OFFSET(Sheet1!B2,1,0))"],
    ["=OFFSET(XLOOKUP(2,Sheet1!A1:A3,Sheet1!C1:C3),1,0)", "=OFFSET(Sheet1!C2,1,0)"],
    ["=OFFSET(XLOOKUP(2,Sheet1!A1:A3,Sheet1!C1:C3),-9,0)", "=OFFSET(Sheet1!C2,-9,0)"],
    ["=OFFSET(TAKE(Sheet1!B1:B3,1),1,0)", "=OFFSET(Sheet1!B1,1,0)"],
    ["=SUM(OFFSET(DROP(Sheet1!B1:C3,1),0,0))", "=SUM(OFFSET(Sheet1!B2:C3,0,0))"],
    ["=OFFSET(DROP(Sheet1!B1:B3,1),-5,0)", "=OFFSET(Sheet1!B2:B3,-5,0)"],
    ["=OFFSET(IF(TRUE,TAKE(Sheet1!B1:B3,1)),1,0)", "=OFFSET(Sheet1!B1,1,0)"],
    ["=OFFSET(CHOOSE(2,Sheet1!B1,Sheet1!C1),1,0)", "=OFFSET(Sheet1!C1,1,0)"],
    ["=OFFSET(LET(x,Sheet1!C1,x),1,0)", "=OFFSET(Sheet1!C1,1,0)"],
    ["=OFFSET(OFFSET(Sheet1!B1,1,0),-9,0)", "=OFFSET(Sheet1!B2,-9,0)"],
    ['=OFFSET(INDIRECT("Sheet1!C1"),1,0)', "=OFFSET(Sheet1!C1,1,0)"],
    ["=ISREF(OFFSET(INDEX(Sheet1!B1:B2,1),1,0))", "=ISREF(OFFSET(Sheet1!B1,1,0))"],
    ["=COUNTA(OFFSET(IF(TRUE,Sheet1!B1),0,0,4))", "=COUNTA(Sheet1!B1:B4)"],
    ['=COUNTA(INDIRECT(IF(TRUE,"Sheet1!B1:B4")))', "=COUNTA(Sheet1!B1:B4)"],
    ["=ROWS(Sheet1!B1:OFFSET(INDEX(Sheet1!B1:B2,1),3,0))", "=ROWS(Sheet1!B1:B4)"],
    ["=SUM(IF(TRUE,Sheet1!B1):OFFSET(INDEX(Sheet1!B1:B2,1),1,0))", "=SUM(Sheet1!B1:B2)"],
  ];

  it("answers as OFFSET of the reference the call names, in the sheet and off it", () => {
    const answers = valuesOf(pairs.flat(), data);
    pairs.forEach(([call, written], index) => assert.deepEqual(answers[index * 2], answers[index * 2 + 1], `${call} against ${written}`));
  });

  it("keeps the answers worked out by hand", () => {
    const formulas = ["=OFFSET(INDEX(Sheet1!B1:B2,1),1,0)", "=OFFSET(INDEX(Sheet1!B1:B2,1),2000000,0)", "=OFFSET(TAKE(Sheet1!B1:B3,1),1,0)"];
    assert.deepEqual(valuesOf(formulas, data), [2, "#REF!", 2]);
  });

  it("is #VALUE! for a base naming no reference, and the base's error for one naming an error", () => {
    const formulas = [
      "=OFFSET(SUM(Sheet1!B1),0,0)",
      "=OFFSET({1},0,0)",
      '=OFFSET("B1",0,0)',
      "=OFFSET(CHOOSE(1,(Sheet1!B1,Sheet1!C1)),0,0)",
      "=OFFSET(INDEX(Sheet1!B1:B2,3),0,0)",
      "=OFFSET(XLOOKUP(9,Sheet1!A1:A3,Sheet1!C1:C3),0,0)",
      "=OFFSET(TAKE({1;2},1),0,0)",
    ];
    assert.deepEqual(valuesOf(formulas, data), ["#VALUE!", "#VALUE!", "#VALUE!", "#VALUE!", "#REF!", "#N/A", "#VALUE!"]);
  });
});

const GENERATED_CASES = 240;
const DEFAULT_SEED = 20261208;
const SEED = Number(process.env["OFFSET_CALL_BASE_SEED"] ?? DEFAULT_SEED);
const LETTERS = "ABCDE";
const SHEET = "Sheet1!";
const ROW_OFFSETS = ["0", "1", "-1", "2", "-4", "1048576", "-10"];
const COLUMN_OFFSETS = ["0", "1", "-1", "-6", "16384"];
const SIZES = [null, "1", "2", "-1", "0"];
const READERS = ["ROW", "COLUMN", "ROWS", "COLUMNS", "SUM", "COUNTA", "ISREF", 'CELL("address",'];

interface Cell {
  row: number;
  col: number;
}

const cellText = ({ row, col }: Cell): string => `${SHEET}${LETTERS[col]}${row}`;
const columnText = (col: number, top: number, bottom: number): string => `${SHEET}${LETTERS[col]}${top}:${LETTERS[col]}${bottom}`;

/** A call answering the reference of `cell`, built one of the ways Excel answers a reference. */
function callNaming(cell: Cell, random: Random): string {
  const ways: ((at: Cell) => string)[] = [
    (at) => `INDEX(${columnText(at.col, 1, GRID_ROWS)},${at.row})`,
    (at) => `XLOOKUP(${at.row},${columnText(0, 1, GRID_ROWS)},${columnText(at.col, 1, GRID_ROWS)})`,
    (at) => `TAKE(${columnText(at.col, at.row, GRID_ROWS)},1)`,
    (at) => `DROP(${columnText(at.col, 1, at.row)},${at.row - 1})`,
    (at) => `CHOOSE(2,${SHEET}A1,${cellText(at)})`,
    (at) => `IF(TRUE,${cellText(at)})`,
    (at) => `LET(x,${cellText(at)},x)`,
    (at) => `OFFSET(${SHEET}A1,${at.row - 1},${at.col})`,
    (at) => `INDIRECT("${cellText(at)}")`,
  ];
  return pick(random, ways)(cell);
}

/** A call naming `cell`, sometimes one call inside another (`IF(TRUE,INDEX(…))`). */
function nestedCallNaming(cell: Cell, random: Random): string {
  const call = callNaming(cell, random);
  return random() < 0.3 ? `IF(TRUE,${call})` : call;
}

function offsetArguments(random: Random): string {
  const [height, width] = [pick(random, SIZES), pick(random, SIZES)];
  const sizes = width === null ? (height === null ? "" : `,${height}`) : `,${height ?? ""},${width}`;
  return `${pick(random, ROW_OFFSETS)},${pick(random, COLUMN_OFFSETS)}${sizes}`;
}

const readOf = (reader: string, argument: string): string => (reader.endsWith(",") ? `=${reader}${argument})` : `=${reader}(${argument})`);

describe("generated OFFSET of a call answering a reference", () => {
  it("answers what OFFSET of the reference the call names answers", () => {
    const random = seededRandom(SEED);
    const pairs = Array.from({ length: GENERATED_CASES }, (): [string, string] => {
      const cell = { row: 1 + Math.floor(random() * GRID_ROWS), col: 1 + Math.floor(random() * (GRID_COLUMNS - 1)) };
      const [args, reader] = [offsetArguments(random), pick(random, READERS)];
      return [readOf(reader, `OFFSET(${nestedCallNaming(cell, random)},${args})`), readOf(reader, `OFFSET(${cellText(cell)},${args})`)];
    });
    const answers = valuesOf(pairs.flat(), dataSheet(random));
    pairs.forEach(([call, written], index) => assert.deepEqual(answers[index * 2], answers[index * 2 + 1], `seed ${SEED}: ${call} against ${written}`));
  });
});
