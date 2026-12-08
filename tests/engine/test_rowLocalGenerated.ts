// A SUMPRODUCT expression answered row by row over tall ranges past the sheet is evaluated over its ranges
// cut one row past the sheet, that row standing for all below. The same sheets written out with blank
// cells far enough that every range lies inside them are evaluated row by row in full. Over generated
// workbooks, each formula must answer alike both ways.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { paddedWorkbook, type GeneratedSheet } from "./gridReadGenerator.ts";
import { FORMULA_COLUMN, PADDED_COLUMNS, PADDED_ROWS, rowLocalWorkbook } from "./rowLocalGenerator.ts";
import { seededRandom } from "./seededRandom.ts";

const SEEDS = 12;

const formulaAnswers = (sheets: GeneratedSheet[]) =>
  (new SpreadsheetEngine().calculateWorkbook(structuredClone(sheets))[0]?.data ?? []).map((row) => row[FORMULA_COLUMN]);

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
