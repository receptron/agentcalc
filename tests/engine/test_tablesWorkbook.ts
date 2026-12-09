// Seven sheets of IronCalc's tables.xlsx, with their tables, calculated here beside the answers Excel cached in the file:
// totals rows, @ over a span of columns, #All / #Data / #Headers / #Totals, column names that need escapes
// (`Table9['#Shame]`, `Table9[Totals '[']^&*@'#$,,<>]`), and SUBTOTAL over rows hidden by hand and rows a table's filter
// hides, written and reached through OFFSET and INDIRECT. The last part checks that the hidden rows decide those answers.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { calculateSheet, type SheetData } from "../../src/engine/index.ts";
import { cellPosition } from "./recordedExcelCases.ts";
import { RELATIVE_TOLERANCE } from "./closeness.ts";
import { isRecord } from "../../src/engine/guards.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { RowSpan } from "../../src/engine/types.ts";

type Stored = string | number | boolean;

interface RecordedSheet {
  name: string;
  tables: { name: string; range: string; totalsRow: boolean }[];
  data: Stored[][];
  expected: Record<string, Stored>;
  hiddenRows?: RowSpan[];
  filteredRows?: RowSpan[];
}

const isStored = (value: unknown): value is Stored => ["string", "number", "boolean"].includes(typeof value);
const isTable = (value: unknown): boolean => isRecord(value) && typeof value["name"] === "string" && typeof value["range"] === "string";
const isSpan = (value: unknown): boolean => isRecord(value) && typeof value["first"] === "number" && typeof value["last"] === "number";
const areSpans = (value: unknown): boolean => value === undefined || (Array.isArray(value) && value.every(isSpan));

const isRecordedSheet = (value: unknown): value is RecordedSheet =>
  isRecord(value) &&
  typeof value["name"] === "string" &&
  Array.isArray(value["tables"]) &&
  value["tables"].every(isTable) &&
  Array.isArray(value["data"]) &&
  value["data"].every((row) => Array.isArray(row) && row.every(isStored)) &&
  isRecord(value["expected"]) &&
  Object.values(value["expected"]).every(isStored) &&
  areSpans(value["hiddenRows"]) &&
  areSpans(value["filteredRows"]);

const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/ironcalc-tables-excel.json", import.meta.url), "utf8"));
const recorded = isRecord(parsed) && Array.isArray(parsed["sheets"]) ? parsed["sheets"].filter(isRecordedSheet) : [];

type RowsKept = "hiding" | "none";

const engineSheetsOf = (rows: RowsKept): SheetData[] =>
  recorded.map(({ name, tables, data, hiddenRows, filteredRows }) => ({
    name,
    tables,
    data: data.map((row) => row.map((v) => ({ v }))),
    ...(rows === "hiding" && hiddenRows !== undefined ? { hiddenRows } : {}),
    ...(rows === "hiding" && filteredRows !== undefined ? { filteredRows } : {}),
  }));

/** The cells of `sheet` whose answer is not the one Excel cached. */
function differing(sheet: RecordedSheet, engineSheets: SheetData[]): string[] {
  const target = engineSheets.find((each) => each.name === sheet.name);
  assert.ok(target);
  const calculated = calculateSheet(target, engineSheets, { skipFormatting: true }).data;
  return Object.entries(sheet.expected).flatMap(([address, expected]) => {
    const { row, col } = cellPosition(address);
    const value = calculated[row]?.[col];
    const answer = isSpreadsheetErrorValue(value) ? value.code : value;
    const agrees =
      typeof expected === "number" && typeof answer === "number"
        ? Math.abs(answer - expected) <= RELATIVE_TOLERANCE * Math.max(1, Math.abs(expected))
        : answer === expected;
    return agrees ? [] : [`${sheet.name}!${address} ${String(sheet.data[row]?.[col])}: ${String(answer)}, Excel ${String(expected)}`];
  });
}

describe("IronCalc's tables workbook", () => {
  it("holds the seven sheets in the file's order, and the rows the file hides", () => {
    assert.deepEqual(
      recorded.map((sheet) => sheet.name),
      ["WithHeaders", "Sheet2", "Hidden", "filters", "Functions Filters", "Functions Hidden", "Escape"],
    );
    assert.deepEqual(
      recorded.map((sheet) => [sheet.hiddenRows?.length ?? 0, sheet.filteredRows?.length ?? 0]),
      [
        [0, 0],
        [0, 0],
        [1, 0],
        [0, 2],
        [0, 10],
        [3, 0],
        [0, 0],
      ],
    );
  });

  recorded.forEach((sheet) => {
    it(`answers what Excel cached on ${sheet.name}`, () => {
      assert.deepEqual(differing(sheet, engineSheetsOf("hiding")), []);
    });
  });

  it("answers otherwise on each sheet that hides rows once they are shown", () => {
    const shown = engineSheetsOf("none");
    recorded
      .filter((sheet) => sheet.hiddenRows !== undefined || sheet.filteredRows !== undefined)
      .forEach((sheet) => assert.notDeepEqual(differing(sheet, shown), [], sheet.name));
  });
});
