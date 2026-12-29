// The sheet the passed-reference suites calculate on: numbers in A1:F10, A11:F12 blank, beside a Sheet2.

import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { isSpreadsheetError, spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";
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

/** Sheet S calculated with `formula` in A13, below a grid of numbers in A1:F10, A11:F12 blank, beside a Sheet2. */
function calculatedSheet(formula: string): CellValue[][] {
  const data = [...GRID.map((row) => [...row]), [{ v: formula }]];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([
    { name: "S", data },
    { name: "Sheet2", data: SHEET2 },
  ]);
  assert.ok(sheet, "the sheet is calculated");
  return sheet.data;
}

/** What `formula` answers on sheet S below a grid of numbers in A1:F10, A11:F12 blank, beside a Sheet2. */
export const answer = (formula: string): CellValue => cellAt(calculatedSheet(formula), ROWS, 0);

/** The `rows` by `cols` block from A13 where `formula` is written, as `answer` calculates it: a spill's cells, and null
 *  where the sheet holds no cell. */
export function spilledAnswer(formula: string, rows: number, cols: number): (CellValue | null)[][] {
  const data = calculatedSheet(formula);
  return Array.from({ length: rows }, (_, row) => Array.from({ length: cols }, (_cell, col) => data[ROWS + row]?.[col] ?? null));
}

/** An evaluator context any read of which fails the test. */
export const readsNothing = {
  getCellValue: () => assert.fail("read"),
  getRangeValues: () => assert.fail("read"),
  evaluateFormula: () => assert.fail("evaluated"),
};

export const expectAnswers = (cases: readonly (readonly [string, CellValue])[]): void =>
  cases.forEach(([formula, expected]) => assert.deepEqual(answer(formula), expected, formula));

// A1:B2 and A1:C3 summed, and B2:A11 (A2:B11) summed.
export const [A1_B2, A1_C3, B2_A11] = [1 + 2 + 11 + 12, 1 + 2 + 3 + 11 + 12 + 13 + 21 + 22 + 23, 927];

// Row 8 holds `=NA()` in E8 and `=1/0` in F8, by column.
const ERROR_ROW = 7;
const ERROR_CELLS: Readonly<Record<number, { v: string }>> = { 4: { v: "=NA()" }, 5: { v: "=1/0" } };

/** What each formula `texts` writes answers below a grid of numbers with #N/A in E8 and #DIV/0! in F8, an error read as its value. */
export function engineValues(texts: readonly string[]): Map<string, FormulaValue> {
  const grid = GRID.map((row, at) => row.map((cell, col) => (at === ERROR_ROW ? (ERROR_CELLS[col] ?? cell) : cell)));
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [...grid, ...texts.map((text) => [{ v: `=${text}` }])] }]);
  assert.ok(sheet, "the sheet is calculated");
  return new Map(
    texts.map((text, at) => {
      const value = cellAt(sheet.data, ROWS + at, 0);
      return [text, isSpreadsheetError(value) ? spreadsheetError(value) : value];
    }),
  );
}
