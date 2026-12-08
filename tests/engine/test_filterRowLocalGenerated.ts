// FILTER over tall ranges past the sheet reads them row by row (rowLocalFilter.ts) when the rows below the
// sheet are left out. Over generated workbooks, every cell, error and loop must come out as for the same
// sheets written out with blank cells, where every range lies inside the sheet and is read in full.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { paddedWorkbook, type GeneratedSheet } from "./gridReadGenerator.ts";
import { filterRowLocalWorkbook, PADDED_FILTER_COLUMNS, PADDED_TALL_ROWS } from "./filterRowLocalGenerator.ts";
import { seededRandom } from "./seededRandom.ts";
import type { CellValue } from "../../src/engine/types.ts";

const SEEDS = 60;

const isBlankRow = (row: readonly CellValue[]): boolean => row.every((cell) => cell === "");

/** Each sheet's cells in the generated columns, a blank as "", without the blank rows below, its errors and loops. */
function sheetResults(sheets: GeneratedSheet[]) {
  return new SpreadsheetEngine().calculateWorkbook(structuredClone(sheets)).map(({ data, errors, circularLoops }) => {
    const rows = data.map((row) => Array.from({ length: PADDED_FILTER_COLUMNS }, (_, col) => row[col] ?? ""));
    const last = rows.findLastIndex((row) => !isBlankRow(row));
    return { cells: rows.slice(0, last + 1), errors, circularLoops };
  });
}

describe("generated FILTERs over tall ranges past the sheet", () => {
  it(`answer, report and loop as the same sheets written out with blank cells (seeds 0–${SEEDS - 1})`, () => {
    Array.from({ length: SEEDS }, (_, seed) => seed).forEach((seed) => {
      const sheets = filterRowLocalWorkbook(seededRandom(seed));
      assert.deepEqual(sheetResults(sheets), sheetResults(paddedWorkbook(sheets, PADDED_TALL_ROWS, PADDED_FILTER_COLUMNS)), `seed ${seed}`);
    });
  });
});
