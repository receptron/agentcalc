// A workbook with a Data sheet and a sheet P holding pivots, calculated, for the pivot and GETPIVOTDATA tests.

import { calculateSheet } from "../../src/engine/index.ts";
import "../../src/engine/functions/index.ts";
import { readPivotTables } from "../../src/engine/pivotTables.ts";
import type { CellValue, SheetData } from "../../src/engine/types.ts";

type Written = string | number | boolean;

export const SALES: Written[][] = [
  ["Region", "Month", "Product", "Salesperson", "Sales"],
  ["North", "March", "Produce", "Buchanan", 10201],
  ["North", "March", "Beverages", "Davolio", 3522],
  ["North", "April", "Produce", "Davolio", 6328],
  ["South", "March", "Meat", "Buchanan", 8414],
  ["South", "April", "Beverages", "Buchanan", 5487],
  ["North", "March", "Meat", "Davolio", 8200],
  ["South", "April", "Produce", "Davolio", 7173],
];

const cellsOf = (rows: readonly (readonly Written[])[]): SheetData["data"] => rows.map((row) => row.map((v) => ({ v })));

export interface PivotBook {
  data?: readonly (readonly Written[])[];
  /** Sheet P's cells as written. */
  cells?: readonly (readonly Written[])[];
  pivots: unknown;
}

/** The workbook's sheets for the engine: Data, then P with its pivots read. */
export function pivotSheets({ data = SALES, cells = [], pivots }: PivotBook): SheetData[] {
  const read = readPivotTables(pivots);
  return [
    { name: "Data", data: cellsOf(data) },
    { name: "P", data: cellsOf(cells), pivots: read.pivots },
  ];
}

/** Sheet `name` of the workbook calculated, before display formatting. */
export function calculatedSheet(sheets: SheetData[], name: string): CellValue[][] {
  const sheet = sheets.find((each) => each.name === name);
  if (sheet === undefined) throw new Error(`no sheet ${name}`);
  return calculateSheet(sheet, sheets, { skipFormatting: true }).data;
}

/** Sheet P calculated. */
export const calculatedP = (book: PivotBook): CellValue[][] => calculatedSheet(pivotSheets(book), "P");
