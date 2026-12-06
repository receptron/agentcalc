// A range reaching past the sheet is read sparsely by the database functions, the matrix functions,
// AND / OR / XOR, SUMPRODUCT and the pairing sums; the same sheets written out with blank cells far
// enough that every range lies inside them are read whole. Over generated workbooks, every formula must
// answer alike both ways, and every workbook must finish, a database function whose computed criteria
// calculate its own formula included.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { CROWDED_SHAPE, PLAIN_SHAPE, formulaPlaces, gridReadWorkbook, paddedWorkbook, type GeneratedSheet, type WorkbookShape } from "./gridReadGenerator.ts";
import { seededRandom } from "./seededRandom.ts";

const SEEDS = 150;
/** Enough crowded seeds to meet several workbooks that never finished before. */
const CROWDED_SEEDS = 600;

const firstSheetRows = (sheets: GeneratedSheet[]) => new SpreadsheetEngine().calculateWorkbook(structuredClone(sheets))[0]?.data ?? [];

/** Each formula of each seed's workbook answers alike read sparsely and padded. */
function assertSparseAsPadded(shape: WorkbookShape, seeds: number): void {
  Array.from({ length: seeds }, (_, seed) => seed).forEach((seed) => {
    const sheets = gridReadWorkbook(seededRandom(seed), shape);
    const [sparse, padded] = [firstSheetRows(sheets), firstSheetRows(paddedWorkbook(sheets))];
    formulaPlaces(sheets).forEach(([row, col]) => assert.deepEqual(sparse[row]?.[col], padded[row]?.[col], `seed ${seed}, row ${row}, column ${col}`));
  });
}

describe("generated table reads past the sheet", () => {
  it(`answer as the same sheets written out with blank cells (seeds 0–${SEEDS - 1})`, () => assertSparseAsPadded(PLAIN_SHAPE, SEEDS));

  it(`answer alike in crowded workbooks whose database functions read themselves (seeds 0–${CROWDED_SEEDS - 1})`, () =>
    assertSparseAsPadded(CROWDED_SHAPE, CROWDED_SEEDS));
});
