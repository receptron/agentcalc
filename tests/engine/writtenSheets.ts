// Sheets written as plain values and formulas, and the workbook they calculate to.

import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CalculatedSheet, SheetData } from "../../src/engine/types.ts";

export type Written = string | number;

/** A sheet named `name` holding `rows`, each value or formula a cell. */
export const sheetOf = (name: string, rows: readonly (readonly Written[])[]): SheetData => ({ name, data: rows.map((row) => row.map((v) => ({ v }))) });

/** The sheets calculated as one workbook. */
export const calculated = (sheets: readonly SheetData[]): CalculatedSheet[] => new SpreadsheetEngine().calculateWorkbook([...sheets]);
