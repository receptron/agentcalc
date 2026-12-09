// Three sheets of IronCalc's tables.xlsx, with their tables, calculated here beside the answers Excel cached in the file:
// totals rows, @ over a span of columns, #All / #Data / #Headers / #Totals, and column names that need escapes
// (`Table9['#Shame]`, `Table9[Totals '[']^&*@'#$,,<>]`). The file's other sheets hide or filter rows, which SUBTOTAL
// reads and this engine does not model, so they are left out.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { calculateSheet, type SheetData } from "../../src/engine/index.ts";
import { cellPosition } from "./recordedExcelCases.ts";
import { isRecord } from "../../src/engine/guards.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

type Stored = string | number | boolean;

interface RecordedSheet {
  name: string;
  tables: { name: string; range: string; totalsRow: boolean }[];
  data: Stored[][];
  expected: Record<string, Stored>;
}

const isStored = (value: unknown): value is Stored => ["string", "number", "boolean"].includes(typeof value);
const isTable = (value: unknown): boolean => isRecord(value) && typeof value["name"] === "string" && typeof value["range"] === "string";

const isRecordedSheet = (value: unknown): value is RecordedSheet =>
  isRecord(value) &&
  typeof value["name"] === "string" &&
  Array.isArray(value["tables"]) &&
  value["tables"].every(isTable) &&
  Array.isArray(value["data"]) &&
  value["data"].every((row) => Array.isArray(row) && row.every(isStored)) &&
  isRecord(value["expected"]) &&
  Object.values(value["expected"]).every(isStored);

const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/ironcalc-tables-excel.json", import.meta.url), "utf8"));
const recorded = isRecord(parsed) && Array.isArray(parsed["sheets"]) ? parsed["sheets"].filter(isRecordedSheet) : [];

describe("IronCalc's tables workbook", () => {
  it("holds the three sheets and their formulas", () => {
    assert.deepEqual(
      recorded.map((sheet) => sheet.name),
      ["WithHeaders", "Sheet2", "Escape"],
    );
  });

  recorded.forEach((sheet) => {
    it(`answers what Excel cached on ${sheet.name}`, () => {
      const engineSheets: SheetData[] = recorded.map((each) => ({
        name: each.name,
        tables: each.tables,
        data: each.data.map((row) => row.map((v) => ({ v }))),
      }));
      const target = engineSheets.find((each) => each.name === sheet.name);
      assert.ok(target);
      const calculated = calculateSheet(target, engineSheets, { skipFormatting: true }).data;
      Object.entries(sheet.expected).forEach(([address, expected]) => {
        const { row, col } = cellPosition(address);
        const value = calculated[row]?.[col];
        assert.equal(isSpreadsheetErrorValue(value) ? value.code : value, expected, `${sheet.name}!${address} ${String(sheet.data[row]?.[col])}`);
      });
    });
  });
});
