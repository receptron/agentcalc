// A range read kept for the rest of a calculation (keptRangeReads.ts) gives what reading it again
// would. Sheet R of the generated workbooks is read by nothing, so each of its formulas must answer
// alike among all the others, which read the same ranges before and after it, and written alone.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { keptReadWorkbook, type KeptReadSheet } from "./keptReadGenerator.ts";
import { seededRandom } from "./seededRandom.ts";

const SEEDS = 80;

const calculated = (sheets: KeptReadSheet[]) => new SpreadsheetEngine().calculateWorkbook(structuredClone(sheets));

/** The workbook with sheet R holding only the formula at (row, col), in its own place. */
const withReaderAlone = (sheets: KeptReadSheet[], row: number, col: number): KeptReadSheet[] =>
  sheets.map((sheet) =>
    sheet.name === "R" ? { name: "R", data: sheet.data.map((cells, r) => cells.map((cell, c) => (r === row && c === col ? cell : null))) } : sheet,
  );

function assertReadersAnswerAsAlone(seed: number): void {
  const sheets = keptReadWorkbook(seededRandom(seed));
  const readers = sheets.find(({ name }) => name === "R")?.data ?? [];
  const answered = calculated(sheets).find(({ name }) => name === "R")?.data ?? [];
  readers.forEach((cells, row) =>
    cells.forEach((_cell, col) => {
      const alone = calculated(withReaderAlone(sheets, row, col)).find(({ name }) => name === "R")?.data ?? [];
      assert.deepEqual(answered[row]?.[col], alone[row]?.[col], `seed ${seed}, R row ${row}, column ${col}`);
    }),
  );
}

describe("kept range reads", () => {
  it(`answer each formula of an unread sheet as it answers written alone (seeds 0–${SEEDS - 1})`, () =>
    Array.from({ length: SEEDS }, (_, seed) => seed).forEach(assertReadersAnswerAsAlone));
});
