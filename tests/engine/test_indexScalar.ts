// INDEX of a value that is no reference (`INDEX(STDEV.P({1,1},2,3,4,5),2)`): Excel reads it as a 1×1
// table, as it reads a single cell holding that value, so index 1 or 0 picks it and 2 is #REF!.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { errorCodeOf } from "../../src/engine/spreadsheet-errors.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

const FORMULA_ROW = 2;
const FORMULA_COL = 2;
const SHEET_SIZE = 5;

/** What `formula` answers with A1 holding `held`, as text that compares whole. */
function answered(formula: string, held: string | number | boolean = ""): string {
  const data = Array.from({ length: SHEET_SIZE }, () => Array.from({ length: SHEET_SIZE }, (): { v: string | number | boolean } => ({ v: "" })));
  const [heldCell, formulaCell] = [data[0]?.[0], data[FORMULA_ROW]?.[FORMULA_COL]];
  if (heldCell) heldCell.v = held;
  if (formulaCell) formulaCell.v = formula;
  const value = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[FORMULA_ROW]?.[FORMULA_COL];
  return JSON.stringify(errorCodeOf(value ?? "") ?? value);
}

describe("INDEX of a value that is no reference, against Excel's recorded answers", () => {
  recordedCases("index-scalar-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe("INDEX of a value that is no reference", () => {
  it("picks the value at a drawn position whatever A1 holds", () => {
    assert.equal(answered("=INDEX(SUM(1,2),1+0*RAND())"), "3");
    assert.equal(answered("=INDEX(5,1+0*RAND())"), "5");
  });

  it("picks the value at index 1 or 0, and is #REF! past it and #VALUE! below 0", () => {
    assert.equal(answered("=INDEX(SUM(1,2),1)"), "3");
    assert.equal(answered("=INDEX(SUM(1,2),0)"), "3");
    assert.equal(answered("=INDEX(SUM(1,2),1,1)"), "3");
    assert.equal(answered("=INDEX(SUM(1,2),2)"), '"#REF!"');
    assert.equal(answered("=INDEX(SUM(1,2),1,2)"), '"#REF!"');
    assert.equal(answered("=INDEX(SUM(1,2),-1)"), '"#VALUE!"');
  });

  it("takes no area number, as an array takes none", () => {
    assert.equal(answered("=INDEX(5,1,1,1)"), '"#VALUE!"');
  });
});

// ---- generated: value kinds × index forms × readers ----

/** Each value as INDEX's argument and as a cell holding it. Error values are left out: an error
 *  argument answers itself before INDEX reads a position, which no recording shows Excel doing. */
const VALUES: [string, string | number | boolean][] = [
  ["5", 5],
  ["-2.5", -2.5],
  ["0", 0],
  ['"a"', "a"],
  ['""', '=""'],
  ["TRUE", true],
  ["FALSE", false],
  ["SUM(1,2)", 3],
  ["1+1", 2],
  ["STDEV.P({1,1},2,3,4,5)", "=STDEV.P({1,1},2,3,4,5)"],
  ["OR({FALSE,FALSE},FALSE)", false],
  ['CONCAT("x","y")', "xy"],
];
const INDEXES = [",1", ",0", ",2", ",-1", ",1,1", ",1,2", ",0,0", ",2,1", ",1.9", ',"1"', ",TRUE", ",1,0", ",0,1", ",1/0"];
const VALUE_READERS = ["#", "ERROR.TYPE(#)", '#&""'];

describe("INDEX of a value, generated over value kinds, index forms and readers", () => {
  it("answers what INDEX of a single cell holding that value answers", () => {
    VALUES.forEach(([written, held]) =>
      INDEXES.forEach((index) =>
        VALUE_READERS.forEach((reader) => {
          const formula = `=${reader.replace("#", `INDEX(${written}${index})`)}`;
          assert.equal(answered(formula, held), answered(`=${reader.replace("#", `INDEX(A1${index})`)}`, held), formula);
        }),
      ),
    );
  });

  it("is one row and one column to ROWS and COLUMNS where it picks the value, and never a reference", () => {
    VALUES.forEach(([written]) =>
      INDEXES.forEach((index) => {
        const call = `INDEX(${written}${index})`;
        const picks = !answered(`=ISERROR(${call})`).includes("true");
        assert.equal(answered(`=ISREF(${call})`), "false", call);
        if (picks) assert.equal(answered(`=ROWS(${call})&","&COLUMNS(${call})`), '"1,1"', call);
      }),
    );
  });
});
