// What APPEND spills over tables written each on its own sheet (T1, T2, …), read from sheet "F".

import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

const LETTER_A = "A".charCodeAt(0);

/** The table's range on its sheet: A1 to its last column and row. */
const rangeOf = (table: readonly (readonly StoredCellValue[])[], index: number): string => {
  const width = Math.max(1, ...table.map((row) => row.length));
  return `T${index + 1}!A1:${String.fromCharCode(LETTER_A + width - 1)}${table.length}`;
};

/** The formula's whole answer grid on sheet F: `APPEND(` the tables' ranges and `extra` `)`. */
export function appendOver(tables: readonly (readonly (readonly StoredCellValue[])[])[], extra = ""): CellValue[][] {
  const formula = `=APPEND(${tables.map(rangeOf).join(",")}${extra})`;
  const sheets: SheetData[] = tables.map((table, index) => ({ name: `T${index + 1}`, data: table.map((row) => row.map((v) => ({ v }))) }));
  const formulaSheet = new SpreadsheetEngine().calculateWorkbook([...sheets, { name: "F", data: [[{ v: formula }]] }]).at(-1);
  return formulaSheet?.data ?? [];
}
