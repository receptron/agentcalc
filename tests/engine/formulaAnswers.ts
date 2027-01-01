// What a formula answers, calculated in the small sheets the engine tests build around it.

import assert from "node:assert/strict";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import type { CellValue, DefinedNameSpec, StoredCellValue } from "../../src/engine/types.ts";
import type { SparklineCell } from "../../src/engine/sparklineCells.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { cellAt } from "./cellAccess.ts";

/** What `formula` answers alone in A1. */
export const formulaValue = (formula: string): CellValue =>
  cellAt(new SpreadsheetEngine().calculate({ name: "S", data: [[{ v: formula }]] } satisfies SheetData).data, 0, 0);

/** The error code a formula answers (a calculated sheet holds it as its text), or null for a value. */
export const errorCodeOf = (formula: string): string | null => {
  const value = formulaValue(formula);
  if (isSpreadsheetErrorValue(value)) return value.code;
  return typeof value === "string" && value.startsWith("#") ? value : null;
};

/** The chart a sheet shows for `formula`, alone in its first cell. */
export const shownChart = (formula: string): SparklineCell["chart"]["values"] | undefined =>
  new SpreadsheetEngine().calculate({ name: "S", data: [[{ v: formula }]] }).sparklines?.[0]?.chart.values;

/** What TEXT answers for `value`, a number or a text, and `code`. */
export const textOf = (value: number | string, code: string): CellValue => {
  const written = typeof value === "number" ? String(value) : `"${value}"`;
  return formulaValue(`=TEXT(${written},"${code.replaceAll('"', '""')}")`);
};

/** Each formula, alone in A1, answers its expected value. */
export const expectAll = (cases: readonly (readonly [string, unknown])[]): void =>
  cases.forEach(([formula, expected]) => assert.equal(formulaValue(formula), expected, formula));

/** What `formula` answers in A1 of a sheet defining `names`. */
export const answerWithNames = (formula: string, names: DefinedNameSpec[]): CellValue => {
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: formula }]], names }]);
  return sheet?.data[0]?.[0] ?? null;
};

/** What `formula` answers in B1 beside `column` in column A. */
export function answerBeside(column: readonly number[], formula: string): CellValue {
  const data = column.map((value, row) => [{ v: value }, { v: row === 0 ? formula : "" }]);
  return cellAt(new SpreadsheetEngine().calculate({ name: "S", data }).data, 0, 1);
}

/** What `formula` answers in column A of the row after `rows`. */
export function valueBelow(rows: readonly (readonly StoredCellValue[])[], formula: string): CellValue {
  const data = rows.map((row) => row.map((value) => ({ v: value })));
  data.push([{ v: formula }]);
  return cellAt(new SpreadsheetEngine().calculate({ name: "S", data }).data, data.length - 1, 0);
}

/** What `formula`, written beside `rows` (a column apart, in the first row), spills. */
function cellsBeside(formula: string, rows: readonly (readonly StoredCellValue[])[]): CellValue[][] {
  const width = rows[0]?.length ?? 0;
  const data = rows.map((row, r) => [...row, "", r === 0 ? formula : ""].map((v) => ({ v })));
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return (sheet?.data ?? []).map((row) => row.slice(width + 1));
}

export function spilledBeside(formula: string, rows: readonly (readonly StoredCellValue[])[]): CellValue[][] {
  return cellsBeside(formula, rows).filter((row) => row.some((cell) => cell !== ""));
}

/** The block a formula spills beside `rows`, up to its last filled row and column, blanks inside it kept. */
export function spilledBlockBeside(formula: string, rows: readonly (readonly StoredCellValue[])[]): CellValue[][] {
  const cells = cellsBeside(formula, rows);
  const filled = (row: readonly CellValue[]): number => row.reduce<number>((last, cell, c) => (cell === "" ? last : c + 1), 0);
  const height = cells.reduce<number>((last, row, r) => (filled(row) > 0 ? r + 1 : last), 0);
  const width = cells.reduce((widest, row) => Math.max(widest, filled(row)), 0);
  return cells.slice(0, height).map((row) => Array.from({ length: width }, (_, c): CellValue => row[c] ?? ""));
}

/** The cells of a `rows` × `columns` block from A1, row by row. */
/** The column a formula spills beside `rows`, blanks inside it kept; anything in a further column fails. */
export function spilledColumnBeside(formula: string, rows: readonly (readonly StoredCellValue[])[]): CellValue[] {
  const cells = cellsBeside(formula, rows);
  const wide = cells.findIndex((row) => row.slice(1).some((cell) => cell !== ""));
  if (wide !== -1) throw new Error(`${formula} spilled past one column in row ${wide}`);
  const column = cells.map(([value]) => value ?? "");
  const length = column.reduce<number>((last, value, r) => (value === "" ? last : r + 1), 0);
  return column.slice(0, length);
}

export const rowMajorCells = (rows: number, columns: number): { row: number; col: number }[] =>
  Array.from({ length: rows }, (_, row) => Array.from({ length: columns }, (_cell, col) => ({ row, col }))).flat();

/** Each formula's value, one per row of column A on sheet "F", after the data sheets. */
export function valuesOn(dataSheets: SheetData[], formulas: string[]): CellValue[] {
  const sheets: SheetData[] = [...dataSheets, { name: "F", data: formulas.map((formula) => [{ v: formula }]) }];
  const formulaSheet = new SpreadsheetEngine().calculateWorkbook(sheets).at(-1);
  assert.ok(formulaSheet, "the formula sheet is calculated");
  return formulas.map((_, row) => cellAt(formulaSheet.data, row, 0));
}

/** Sheet S with A1:A3 holding 1 to 3. */
export const ONE_TO_THREE_SHEET: SheetData = { name: "S", data: [[{ v: 1 }], [{ v: 2 }], [{ v: 3 }]] };

/** What `formula` answers alone in the first cell of the formula sheet beside `ONE_TO_THREE_SHEET`, so its draws are
 *  seeded as any other's there. */
export const answerBesideOneToThree = (formula: string): CellValue => valuesOn([ONE_TO_THREE_SHEET], [formula])[0] ?? null;

/** Sheet S with A1:A3 holding 1, 2, 4 and B1:B3 holding 4, 2, 1. */
export const RISING_FALLING_SHEET: SheetData = {
  name: "S",
  data: [
    [{ v: 1 }, { v: 4 }],
    [{ v: 2 }, { v: 2 }],
    [{ v: 4 }, { v: 1 }],
  ],
};
