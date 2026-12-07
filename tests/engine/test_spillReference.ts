// The spilled range reference `A1#` and ANCHORARRAY: the written rule over generated formulas in both
// directions, and the answers Excel recorded. Recorded answers: formulon's oracle tests (libraz/formulon,
// Apache-2.0, tests/oracle/targets/mac-365-en_US/golden/dynamic_array.golden.json, Excel 365 for Mac,
// the formula at Z1) and IronCalc's xlsx/tests/calc_tests/spill_operator.xlsx (saved by Excel).
// Rerun the properties with SPILL_REFERENCE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { withSpillReferencesAsCalls } from "../../src/engine/spillReference.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { expression } from "./formulaGenerator.ts";
import { seededRandom } from "./seededRandom.ts";

type Placed = Readonly<Record<string, string | number>>;

const COLUMN_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const SHEET_ROWS = 12;
const SHEET_COLUMNS = 26;
const SEED = Number(process.env["SPILL_REFERENCE_SEED"] ?? Date.now() % 100000);
const GENERATED_CASES = 300;

const emptyGrid = (): { v: string | number | null }[][] =>
  Array.from({ length: SHEET_ROWS }, () => Array.from({ length: SHEET_COLUMNS }, (): { v: string | number | null } => ({ v: null })));

const position = (ref: string): { row: number; col: number } => ({ row: Number(ref.slice(1)) - 1, col: COLUMN_LETTERS.indexOf(ref.charAt(0)) });

function filled(placed: Placed): { v: string | number | null }[][] {
  const data = emptyGrid();
  Object.entries(placed).forEach(([ref, value]) => {
    const { row, col } = position(ref);
    const line = data[row];
    if (line === undefined || col < 0) throw new Error(`no cell ${ref} in the test sheet`);
    line[col] = { v: value };
  });
  return data;
}

/** What the formula at `at` answers in its own cell, on a sheet holding `placed`. */
function answer(placed: Placed, formula: string, at = "Z1"): CellValue {
  const grid = new SpreadsheetEngine().calculate({ name: "S", data: filled({ ...placed, [at]: formula }) }).data;
  const { row, col } = position(at);
  return grid[row]?.[col] ?? null;
}

describe("withSpillReferencesAsCalls", () => {
  const cases: [string, string][] = [
    ["SUM(A1#)", "SUM(ANCHORARRAY(A1))"],
    ["$A$1#", "ANCHORARRAY($A$1)"],
    ["SUM(Sheet2!B3#)", "SUM(ANCHORARRAY(Sheet2!B3))"],
    ["SUM('My Sheet'!B3#)", "SUM(ANCHORARRAY('My Sheet'!B3))"],
    ["SUM(OFFSET(A1,1,0)#)", "SUM(ANCHORARRAY(OFFSET(A1,1,0)))"],
    ["SUM((A1)#)", "SUM(ANCHORARRAY((A1)))"],
    ["LET(x,A1,SUM(x#))", "LET(x,A1,SUM(ANCHORARRAY(x)))"],
    ["A1#+B2#", "ANCHORARRAY(A1)+ANCHORARRAY(B2)"],
  ];
  cases.forEach(([written, read]) => it(`${written} reads as ${read}`, () => assert.equal(withSpillReferencesAsCalls(written), read)));

  const untouched = ["IF(A1,#N/A)", "Sheet1!#REF!", '"A1#"&B1', "#DIV/0!+1", "(#N/A)", "1+ #REF!", "'#Sheet'!A1", "", "#"];
  untouched.forEach((written) => it(`${JSON.stringify(written)} is left as written`, () => assert.equal(withSpillReferencesAsCalls(written), written)));

  it(`leaves every generated formula without one as written (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    Array.from({ length: GENERATED_CASES }, () => expression(random)).forEach((formula) => assert.equal(withSpillReferencesAsCalls(formula), formula, formula));
  });
});

describe("answers Excel recorded", () => {
  const sequence = { A1: "=SEQUENCE(3)" };
  it("SUM of a spilled SEQUENCE", () => assert.equal(answer(sequence, "=SUM(A1#)"), 6));
  it("ROWS of a spilled SEQUENCE", () => assert.equal(answer(sequence, "=ROWS(A1#)"), 3));
  it("an OFFSET anchor", () => assert.equal(answer({ A2: "=SEQUENCE(2,2)" }, "=SUM(OFFSET(A1,1,0)#)"), 10));
  it("a typed value is #REF!", () => assert.equal(answer({ B1: 42 }, "=B1#"), "#REF!"));
  it("a blank is #REF!", () => assert.equal(answer({}, "=E1#"), "#REF!"));
  it("a formula answering a number is that number", () => assert.equal(answer({ B1: "=1+1" }, "=B1#"), 2));
  it("a formula answering text is that text", () => assert.equal(answer({ B1: '="x"' }, "=B1#"), "x"));
  it("a formula answering an error is that error", () => assert.equal(answer({ B1: "=1/0" }, "=B1#"), "#DIV/0!"));
  it("ROWS of a formula answering an error is 1", () => assert.equal(answer({ B1: "=NA()" }, "=ROWS(B1#)"), 1));
  it("ISREF of it is TRUE", () => assert.equal(answer({ B1: "=NA()" }, "=ISREF(B1#)"), true));
  it("a formula reading a blank is 0", () => assert.equal(answer({ B1: "=A5" }, "=B1#"), 0));
  it("an INDIRECT anchor", () => assert.equal(answer(sequence, '=SUM(INDIRECT("A1")#)'), 6));
  it("a CHOOSE anchor", () => assert.equal(answer(sequence, "=SUM(CHOOSE(1,A1)#)"), 6));
  it("an IF anchor", () => assert.equal(answer(sequence, "=SUM(IF(TRUE,A1)#)"), 6));
  it("a bracketed anchor", () => assert.equal(answer(sequence, "=SUM((A1)#)"), 6));
  it("a LET name", () => assert.equal(answer(sequence, "=LET(x,A1,SUM(x#))"), 6));
  it("nested OFFSETs", () => assert.equal(answer(sequence, "=SUM(OFFSET(OFFSET(A1,0,0),0,0)#)"), 6));
  it("a multi-cell anchor is #REF!", () => assert.equal(answer({ A1: "=SEQUENCE(2,2)" }, "=SUM(OFFSET(A1,0,0,2,2)#)"), "#REF!"));
  it("a computed anchor holding nothing is #REF!", () => assert.equal(answer(sequence, "=SUM(OFFSET(A1,0,5)#)"), "#REF!"));
  it("IronCalc: ANCHORARRAY of a typed value is #REF!", () => assert.equal(answer({ A2: 12 }, "=SUM(ANCHORARRAY(A2))"), "#REF!"));
  it("IronCalc: ANCHORARRAY of a blank is #REF!", () => assert.equal(answer({}, "=SUM(ANCHORARRAY(B10))"), "#REF!"));
});

describe("the spilled area", () => {
  it("spills whole where the formula is", () => {
    const grid = new SpreadsheetEngine().calculate({ name: "S", data: filled({ A1: "=SEQUENCE(2,2)", D1: "=A1#*10" }) }).data;
    assert.deepEqual([grid[0]?.[3], grid[0]?.[4], grid[1]?.[3], grid[1]?.[4]], [10, 20, 30, 40]);
  });
  it("follows a table that changes size", () => {
    [2, 4, 7].forEach((rows) => assert.equal(answer({ A1: "=SEQUENCE(B12)", B12: rows }, "=ROWS(A1#)"), rows));
  });
  it("is read before the table's own turn comes", () => assert.equal(answer({ C5: "=SEQUENCE(3)" }, "=SUM(C5#)", "A1"), 6));
  it("a table that could not spill is #SPILL!, as its anchor shows", () => assert.equal(answer({ A1: "=SEQUENCE(3)", A2: 5 }, "=SUM(A1#)"), "#SPILL!"));
  it("ANCHORARRAY written as a call", () => assert.equal(answer({ A1: "=SEQUENCE(3)" }, "=SUM(ANCHORARRAY(A1))"), 6));
  it("ANCHORARRAY of something not a reference is #VALUE!", () => assert.equal(answer({}, "=ANCHORARRAY(1+1)"), "#VALUE!"));
  it("reads a table on another sheet", () => {
    const other = { name: "Data", data: filled({ B2: "=SEQUENCE(4)" }) };
    const quoted = { name: "My Sheet", data: filled({ A1: "=SEQUENCE(1,3)" }) };
    const main = { name: "S", data: filled({ A1: "=SUM(Data!B2#)", A2: "=COLUMNS('My Sheet'!A1#)" }) };
    const [result] = new SpreadsheetEngine().calculateWorkbook([main, other, quoted]);
    assert.deepEqual([result?.data[0]?.[0], result?.data[1]?.[0]], [10, 3]);
  });
});

describe(`generated anchors (seed ${SEED})`, () => {
  it("SUM, ROWS and COLUMNS of A1# match the table spilled", () => {
    const random = seededRandom(SEED);
    Array.from({ length: GENERATED_CASES / 10 }).forEach(() => {
      const [rows, columns] = [1 + Math.floor(random() * 4), 1 + Math.floor(random() * 4)];
      const anchor = `${COLUMN_LETTERS.charAt(Math.floor(random() * 6))}${1 + Math.floor(random() * 6)}`;
      const placed = { [anchor]: `=SEQUENCE(${rows},${columns})` };
      const cells = rows * columns;
      assert.equal(answer(placed, `=SUM(${anchor}#)`), (cells * (cells + 1)) / 2, `${anchor} ${rows}x${columns}`);
      assert.equal(answer(placed, `=ROWS(${anchor}#)*100+COLUMNS(${anchor}#)`), rows * 100 + columns);
    });
  });
});
