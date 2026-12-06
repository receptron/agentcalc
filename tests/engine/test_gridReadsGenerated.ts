// A range reaching past the sheet is read sparsely by the database functions, the matrix functions,
// AND / OR / XOR, SUMPRODUCT and the pairing sums; the same sheets written out with blank cells far enough that every range lies inside
// them are read whole. Over generated workbooks, every formula must answer alike both ways.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { formulaPlaces, gridReadWorkbook, paddedWorkbook, type GeneratedSheet } from "./gridReadGenerator.ts";
import { seededRandom } from "./seededRandom.ts";

const SEEDS = 150;

const firstSheetRows = (sheets: GeneratedSheet[]) => new SpreadsheetEngine().calculateWorkbook(structuredClone(sheets))[0]?.data ?? [];

describe("generated table reads past the sheet", () => {
  it(`answer as the same sheets written out with blank cells (seeds 0–${SEEDS - 1})`, () => {
    Array.from({ length: SEEDS }, (_, seed) => seed).forEach((seed) => {
      const sheets = gridReadWorkbook(seededRandom(seed));
      const [sparse, padded] = [firstSheetRows(sheets), firstSheetRows(paddedWorkbook(sheets))];
      formulaPlaces(sheets).forEach(([row, col]) => assert.deepEqual(sparse[row]?.[col], padded[row]?.[col], `seed ${seed}, row ${row}, column ${col}`));
    });
  });
});
