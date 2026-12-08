// A SUMPRODUCT expression answered row by row over tall ranges past the sheet is evaluated over its ranges
// cut one row past the sheet, that row standing for all below. The same sheets written out with blank
// cells far enough that every range lies inside them are evaluated row by row in full. Over generated
// workbooks, each formula must answer alike both ways.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { columnAnswers, paddedWorkbook, type GeneratedSheet } from "./gridReadGenerator.ts";
import { FORMULA_COLUMN, PADDED_COLUMNS, PADDED_ROWS, rowLocalWorkbook } from "./rowLocalGenerator.ts";
import { seededRandom } from "./seededRandom.ts";

const SEEDS = 12;

const formulaAnswers = (sheets: GeneratedSheet[]) => columnAnswers(sheets, FORMULA_COLUMN);

describe("generated SUMPRODUCT expressions over tall ranges past the sheet", () => {
  it(`answer as the same sheets written out with blank cells (seeds 0–${SEEDS - 1})`, () => {
    Array.from({ length: SEEDS }, (_, seed) => seed).forEach((seed) => {
      const sheets = rowLocalWorkbook(seededRandom(seed));
      const padded = formulaAnswers(paddedWorkbook(sheets, PADDED_ROWS, PADDED_COLUMNS));
      const answers = formulaAnswers(sheets);
      (sheets[0]?.data ?? []).forEach((cells, row) => {
        if (typeof cells[FORMULA_COLUMN] === "object" && cells[FORMULA_COLUMN] !== null)
          assert.deepEqual(answers[row], padded[row], `seed ${seed}, row ${row}`);
      });
    });
  });
});

describe("SUMPRODUCT expressions past the sheet that answer a single value", () => {
  it("answer as written out with blank cells, a single value never taken for one row of the ranges", () => {
    // Ranges starting below the sheet's last row: the rows kept are none, so one row past the sheet would be the whole cut.
    const formulas = ["=SUMPRODUCT(IF($A$3,B3:B2500,1/0),B3:B2500)", "=SUMPRODUCT(IF($A$3,B3:B2500,2),B3:B2500)", "=SUMPRODUCT(IF($A$1,B3:B2500,2),B3:B2500)"];
    formulas.forEach((formula) => {
      const sheets: GeneratedSheet[] = [{ name: "Sheet1", data: [[1, 2, null, null, null, null, null, { v: formula }]] }];
      assert.deepEqual(formulaAnswers(sheets)[0], formulaAnswers(paddedWorkbook(sheets, PADDED_ROWS, PADDED_COLUMNS))[0], formula);
    });
  });
});
