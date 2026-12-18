// The sheet the passed-reference suites calculate on: numbers in A1:F10, A11:F12 blank, beside a Sheet2.

import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { cellAt } from "./cellAccess.ts";

const [FILLED_ROWS, COLUMNS] = [10, 6];
export const ROWS = 12;
const ROW_STEP = 10;
export const GRID = Array.from({ length: ROWS }, (_, row) =>
  Array.from({ length: COLUMNS }, (_cell, col) => ({ v: row < FILLED_ROWS ? row * ROW_STEP + col + 1 : "" })),
);
const SHEET2 = [
  [{ v: 5 }, { v: 6 }],
  [{ v: 7 }, { v: 8 }],
];

/** What `formula` answers on sheet S below a grid of numbers in A1:F10, A11:F12 blank, beside a Sheet2. */
export function answer(formula: string): CellValue {
  const data = [...GRID.map((row) => [...row]), [{ v: formula }]];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([
    { name: "S", data },
    { name: "Sheet2", data: SHEET2 },
  ]);
  assert.ok(sheet, "the sheet is calculated");
  return cellAt(sheet.data, ROWS, 0);
}

export const expectAnswers = (cases: readonly (readonly [string, CellValue])[]): void =>
  cases.forEach(([formula, expected]) => assert.deepEqual(answer(formula), expected, formula));

// A1:B2 and A1:C3 summed, and B2:A11 (A2:B11) summed.
export const [A1_B2, A1_C3, B2_A11] = [1 + 2 + 11 + 12, 1 + 2 + 3 + 11 + 12 + 13 + 21 + 22 + 23, 927];
