// Defined names (#1080) and Excel tables (#1090) in one formula: the formula's own structured references are written
// before its names, and those a name's definition brings in after them. Hidden rows (#1182) under a table column too.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withNamesAndTablesWritten } from "../../src/engine/namesAndTablesWritten.ts";
import { calculatedWorkbook } from "../../src/core/workbookCells.ts";
import { dependentCells } from "../../src/core/dependentCells.ts";
import { explainCells } from "../../src/core/explainCells.ts";
import { NO_CUSTOM_FUNCTIONS } from "../../src/engine/customFunctions.ts";
import { withAxisChange } from "../../src/core/axisEdit.ts";
import type { SpreadsheetSheet } from "../../src/core/types.ts";

describe("withNamesAndTablesWritten", () => {
  it("writes the tables before and after the names, in that order", () => {
    const calls: string[] = [];
    const names = (text: string): string => {
      calls.push(`names:${text}`);
      return `${text}+N`;
    };
    const tables = (text: string): string => {
      calls.push(`tables:${text}`);
      return `${text}+T`;
    };
    assert.equal(withNamesAndTablesWritten("A1", names, tables), "A1+T+N+T");
    assert.deepEqual(calls, ["tables:A1", "names:A1+T", "tables:A1+T+N"]);
  });
  it("leaves the text alone when neither pass changes it", () => {
    assert.equal(
      withNamesAndTablesWritten(
        "SUM(B1:B3)",
        (text) => text,
        (text) => text,
      ),
      "SUM(B1:B3)",
    );
  });
});

/** Sales at A1:B4 (Region, Amount), with the names the test gives and a formula in D1. */
const workbook = (names: SpreadsheetSheet["names"], formula: string): SpreadsheetSheet[] => [
  {
    name: "Data",
    data: [
      ["Region", "Amount", null, formula],
      ["N", 10],
      ["S", 20],
      ["E", 30],
    ],
    tables: [{ name: "Sales", range: "A1:B4" }],
    names,
  },
];
const answer = (names: SpreadsheetSheet["names"], formula: string): unknown =>
  calculatedWorkbook(workbook(names, formula), NO_CUSTOM_FUNCTIONS).calculated[0]?.[0]?.[3];

describe("defined names and tables together", () => {
  it("reads a name defined as a structured reference", () => {
    assert.equal(answer([{ name: "Total", refersTo: "=SUM(Sales[Amount])" }], "=Total"), 60);
    assert.equal(answer([{ name: "Amounts", refersTo: "=Sales[Amount]" }], "=SUM(Amounts)*2"), 120);
  });
  it("keeps a column a name is spelled like as the column, and the name as the name outside the brackets", () => {
    const names = [{ name: "Amount", refersTo: "=99" }];
    assert.equal(answer(names, "=SUM(Sales[Amount])"), 60);
    assert.equal(answer(names, "=Amount+SUM(Sales[Amount])"), 159);
  });
  it("answers as before for names without tables and tables without names", () => {
    assert.equal(answer([{ name: "Rate", refersTo: "=0.5" }], "=Rate*SUM(B2:B4)"), 30);
    assert.equal(answer(undefined, "=SUM(Sales[Amount])"), 60);
  });
  it("explains and traces a cell through a name that reads a table", () => {
    const sheets = workbook([{ name: "Total", refersTo: "=SUM(Sales[Amount])" }], "=Total");
    assert.match(explainCells(sheets, ["Data!D1"]).join(), /Data!B2:B4|B2:B4/);
    assert.match(dependentCells(sheets, ["Data!B3"]).join(), /D1/);
  });
});

describe("hidden rows under a table column", () => {
  /** Sales at A1:B4 with row 3 hidden; D1 sums its visible Amounts, D2 all of them. */
  const hidden: SpreadsheetSheet = {
    name: "Data",
    data: [
      ["Region", "Amount", null, "=SUBTOTAL(109,Sales[Amount])"],
      ["N", 10, null, "=SUBTOTAL(9,Sales[Amount])"],
      ["S", 20],
      ["E", 30],
    ],
    tables: [{ name: "Sales", range: "A1:B4" }],
    rows: [{ row: 3, hidden: true }],
  };
  const subtotals = (sheets: SpreadsheetSheet[], row: number): unknown[] => {
    const calculated = calculatedWorkbook(sheets, NO_CUSTOM_FUNCTIONS).calculated[0];
    return [calculated?.[row]?.[3], calculated?.[row + 1]?.[3]];
  };
  it("leaves them out of SUBTOTAL 109 and keeps them in SUBTOTAL 9, as over a plain range", () => {
    assert.deepEqual(subtotals([hidden], 0), [40, 60]);
  });
  it("hides the same data row after a row is inserted above the table, which moves both", () => {
    const moved = withAxisChange([hidden], { sheet: "Data", axis: "row", kind: "insert", at: 1, count: 1 });
    assert.ok(typeof moved !== "string", String(moved));
    assert.deepEqual(subtotals(moved, 1), [40, 60]);
  });
});
