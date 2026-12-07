// A range reaching past the sheet is read with its places past the sheet filled in one step, by the
// lookups, CONCAT and TEXTJOIN, the criteria functions and the table readers; the same sheets written
// out with blank cells far enough that every range lies inside them are read cell by cell. Over
// generated workbooks, every formula must answer alike both ways.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { paddedWorkbook, type GeneratedSheet } from "./gridReadGenerator.ts";
import { rangeRunsWorkbook } from "./rangeRunsGenerator.ts";
import { seededRandom } from "./seededRandom.ts";

const SEEDS = 300;

const firstSheetRows = (sheets: GeneratedSheet[]) => new SpreadsheetEngine().calculateWorkbook(structuredClone(sheets))[0]?.data ?? [];

describe("generated cell-by-cell reads past the sheet", () => {
  it(`answer as the same sheets written out with blank cells (seeds 0–${SEEDS - 1})`, () => {
    Array.from({ length: SEEDS }, (_, seed) => seed).forEach((seed) => {
      const { sheets, places } = rangeRunsWorkbook(seededRandom(seed));
      const [runs, padded] = [firstSheetRows(sheets), firstSheetRows(paddedWorkbook(sheets))];
      places.forEach(([row, col]) => assert.deepEqual(runs[row]?.[col], padded[row]?.[col], `seed ${seed}, row ${row}, column ${col}`));
    });
  });
});
