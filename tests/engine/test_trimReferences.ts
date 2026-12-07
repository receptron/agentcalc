// Trim-range references (`A1:.A10`, `A1.:A10`, `A.:A`, `1:.1`) are their TRIMRANGE calls, as in Excel: the written
// forms rewritten, the answers Excel recorded, and generated sheets where every trim reference answers as the
// rectangle it trims to written out. Rerun one seed with TRIM_REFERENCE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withTrimReferencesAsCalls } from "../../src/engine/trimReferences.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { seededRandom } from "./seededRandom.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { FORMULA_CELL, generatedTrimCase, SHEET_COLUMNS, SHEET_ROWS } from "./trimReferenceGenerator.ts";

describe("withTrimReferencesAsCalls", () => {
  it("writes each trim reference as its TRIMRANGE call: a dot before the `:` trims leading, after it trailing", () => {
    const cases: Record<string, string> = {
      "SUM(A1:.A10)": "SUM(TRIMRANGE(A1:A10,2,2))",
      "ROWS(A1.:A10)": "ROWS(TRIMRANGE(A1:A10,1,1))",
      "ROWS(A1.:.A10)": "ROWS(TRIMRANGE(A1:A10,3,3))",
      "ROWS(A:.A)": "ROWS(TRIMRANGE(A:A,2,2))",
      "ROWS(A.:A)": "ROWS(TRIMRANGE(A:A,1,1))",
      "ROWS(A.:.B)": "ROWS(TRIMRANGE(A:B,3,3))",
      "COLUMNS(1:.1)": "COLUMNS(TRIMRANGE(1:1,2,2))",
      "COLUMNS(1.:3)": "COLUMNS(TRIMRANGE(1:3,1,1))",
      "COLUMNS(1.:.3)": "COLUMNS(TRIMRANGE(1:3,3,3))",
      "SUM($A$1:.$B$9)": "SUM(TRIMRANGE($A$1:$B$9,2,2))",
      "SUM(Sheet2!A1:.A10)": "SUM(TRIMRANGE(Sheet2!A1:A10,2,2))",
      "SUM('My S'!A1.:A10)": "SUM(TRIMRANGE('My S'!A1:A10,1,1))",
      "A1:.A3+B1.:B3": "TRIMRANGE(A1:A3,2,2)+TRIMRANGE(B1:B3,1,1)",
      "a1:.b2": "TRIMRANGE(a1:b2,2,2)",
    };
    Object.entries(cases).forEach(([body, written]) => assert.equal(withTrimReferencesAsCalls(body), written, body));
  });

  it("leaves what is no trim reference as written", () => {
    const cases = [
      "",
      "SUM(A1:A10)",
      "SUM(A:A)",
      "1.5+.5",
      '"A1:.A10"',
      "A1:.A10:B2",
      "B2:A1:.A10",
      "A1:.B",
      "A:.1",
      "XFE1:.XFE5",
      "A1:.A1048577",
      "A1:.LOG10(1)",
      "A1 :.A10",
      "TRUE:.FALSE",
      "LET(x,1,x:.x)",
      "A1:..A10",
      "A1:.",
      ".:A1",
    ];
    cases.forEach((body) => assert.equal(withTrimReferencesAsCalls(body), body, body));
  });

  it("guards only column ends where the formula binds names", () => {
    assert.equal(withTrimReferencesAsCalls("LET(x,1,SUM(A1:.A3)+x)"), "LET(x,1,SUM(TRIMRANGE(A1:A3,2,2))+x)");
    assert.equal(withTrimReferencesAsCalls("LET(x,1,ROWS(A:.A))"), "LET(x,1,ROWS(A:.A))");
  });
});

describe("trim-range references Excel recorded", () => {
  recordedCases("trim-reference-excel.json").forEach((recorded) => {
    it(`${recorded.id}: ${recorded.formula} at ${recorded.cell}`, () => assertRecordedCase(recorded));
  });
});

const COLUMN_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const GENERATED_SHEETS = 400;
const SHEET_SIZE = { rows: 24, columns: 18 };

/** What a formula at FORMULA_CELL answers on a sheet holding `cells`. */
function answerOf(cells: Readonly<Record<string, string | number>>, formula: string): CellValue {
  const data = Array.from({ length: SHEET_SIZE.rows }, () => Array.from({ length: SHEET_SIZE.columns }, (): { v: string | number } => ({ v: "" })));
  const place = (address: string, value: string | number): void => {
    const cell = data[Number(address.slice(1)) - 1]?.[COLUMN_LETTERS.indexOf(address.charAt(0))];
    if (cell === undefined) throw new Error(`no cell ${address} in the test sheet`);
    cell.v = value;
  };
  Object.entries(cells).forEach(([address, value]) => place(address, value));
  place(FORMULA_CELL, formula);
  const formulaRow = Number(FORMULA_CELL.slice(1)) - 1;
  return new SpreadsheetEngine().calculate({ name: "Sheet1", data }).data[formulaRow]?.[COLUMN_LETTERS.indexOf(FORMULA_CELL.charAt(0))] ?? null;
}

describe("generated trim references", () => {
  const seed = Number(process.env["TRIM_REFERENCE_SEED"] ?? Math.floor(Math.random() * 1e6));
  it(`answer as the rectangle they trim to, written out, on ${SHEET_ROWS}×${SHEET_COLUMNS} sheets (seed ${seed})`, () => {
    const random = seededRandom(seed);
    Array.from({ length: GENERATED_SHEETS }).forEach(() => {
      const { sheet, trimmed, explicit } = generatedTrimCase(random);
      const label = `${trimmed} vs ${explicit} on ${JSON.stringify(sheet)} (seed ${seed})`;
      assert.deepEqual(answerOf(sheet, trimmed), answerOf(sheet, explicit), label);
    });
  });
});
