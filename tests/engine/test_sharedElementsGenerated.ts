// An expression over a range reaching far past the sheet evaluates one element for all those whose
// range cells are blank there and whose other pieces are alike. The same sheets written out with blank
// cells far enough that every range lies inside them evaluate every element on its own. Over generated
// workbooks, each formula must answer alike both ways.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { paddedWorkbook, type GeneratedSheet } from "./gridReadGenerator.ts";
import { FORMULA_COLUMN, PADDED_COLUMNS, PADDED_ROWS, sharedElementsWorkbook } from "./sharedElementsGenerator.ts";
import { seededRandom } from "./seededRandom.ts";

const SEEDS = 16;

const formulaAnswers = (sheets: GeneratedSheet[]) =>
  (new SpreadsheetEngine().calculateWorkbook(structuredClone(sheets))[0]?.data ?? []).map((row) => row[FORMULA_COLUMN]);

describe("generated expressions over ranges past the sheet", () => {
  it(`answer as the same sheets written out with blank cells (seeds 0–${SEEDS - 1})`, () => {
    Array.from({ length: SEEDS }, (_, seed) => seed).forEach((seed) => {
      const sheets = sharedElementsWorkbook(seededRandom(seed));
      const padded = formulaAnswers(paddedWorkbook(sheets, PADDED_ROWS, PADDED_COLUMNS));
      const formulaRows = (sheets[0]?.data ?? []).flatMap((cells, row) =>
        typeof cells[FORMULA_COLUMN] === "object" && cells[FORMULA_COLUMN] !== null ? [row] : [],
      );
      const answers = formulaAnswers(sheets);
      formulaRows.forEach((row) => assert.deepEqual(answers[row], padded[row], `seed ${seed}, row ${row}`));
    });
  });
});
