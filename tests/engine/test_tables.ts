// A workbook's tables read from its sheets: where each one's rows are, its column names as Excel names them, and the
// tables that cannot be used.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { columnNames, tableSetOf, tableSpecsOf, type TabledSheet } from "../../src/engine/tables.ts";

const header = (...values: (string | number | boolean)[]) => [values.map((v) => ({ v }))];
const sheet = (name: string, tables: unknown, data = header("a", "b", "c")): TabledSheet => ({ name, tables, data });
const reasons = (sheets: TabledSheet[]): string[] => tableSetOf(sheets).problems.map(({ name, reason }) => `${name}: ${reason}`);

describe("a workbook's tables", () => {
  it("places the header, data and totals rows, ranges written either way round", () => {
    const { tables } = tableSetOf([sheet("S", [{ name: "T", range: "c5:a1", totalsRow: true }])]);
    assert.deepEqual(tables.get("T"), {
      name: "T",
      sheet: "S",
      headerRow: 0,
      firstDataRow: 1,
      lastDataRow: 3,
      totalsRow: 4,
      firstCol: 0,
      columns: ["a", "b", "c"],
    });
    assert.equal(tableSetOf([sheet("S", [{ name: "T", range: "$A$1:$C$2" }])]).tables.get("T")?.totalsRow, null);
  });

  it("names the columns by the header cells: empty ones by place, repeated ones numbered", () => {
    assert.deepEqual(columnNames(["Amount", "", "amount", "Amount"]), ["Amount", "Column2", "amount2", "Amount3"]);
    const { tables } = tableSetOf([sheet("S", [{ name: "T", range: "A1:E2" }], header(2024, true, "=1+1", "Q1"))]);
    assert.deepEqual(tables.get("T")?.columns, ["2024", "TRUE", "Column3", "Q1", "Column5"]);
  });

  it("reads header cells written as bare values", () => {
    const bare: TabledSheet = { name: "S", tables: [{ name: "T", range: "A1:C2" }], data: [["x", 7, true]] };
    assert.deepEqual(tableSetOf([bare]).tables.get("T")?.columns, ["x", "7", "TRUE"]);
  });
});

describe("a workbook's tables", () => {
  it("refuses a bad name, a range that is not one, a table too short, a name twice and an overlap, keeping the first", () => {
    const sheets = [
      sheet("S", [
        { name: "A1", range: "A1:C3" },
        { name: "Sales Data", range: "A1:C3" },
        { name: "r", range: "A1:C3" },
        { name: "T", range: "Other!A1:C3" },
        { name: "T", range: "A1" },
        { name: "T", range: "A1:C1" },
        { name: "T", range: "A1:C2", totalsRow: true },
        { name: "Sales", range: "A1:C3" },
        { name: "sales", range: "E1:F3" },
        { name: "Inner", range: "B2:B4" },
      ]),
      sheet("Other", [{ name: "Inner", range: "B2:B4" }]),
    ];
    assert.deepEqual(reasons(sheets), [
      "A1: a table name starts with a letter or _, then letters, digits, . and _, and is not a cell reference, R, C, TRUE or FALSE",
      "Sales Data: a table name starts with a letter or _, then letters, digits, . and _, and is not a cell reference, R, C, TRUE or FALSE",
      "r: a table name starts with a letter or _, then letters, digits, . and _, and is not a cell reference, R, C, TRUE or FALSE",
      'T: range "Other!A1:C3" is not a range such as A1:C10 on the table\'s own sheet',
      'T: range "A1" is not a range such as A1:C10 on the table\'s own sheet',
      "T: a table needs a header row and at least one data row, and its totals row when it has one",
      "T: a table needs a header row and at least one data row, and its totals row when it has one",
      "sales: sales is defined twice",
      "Inner: it overlaps table Sales",
    ]);
    assert.deepEqual(Array.from(tableSetOf(sheets).tables.keys()), ["SALES", "INNER"]);
  });

  it("refuses a range past Excel's grid, and takes one reaching its last row and column", () => {
    const offGrid = ["A0:A2", "A1:ZZZZ2", "XFE1:XFE2", "A1048576:A1048577"];
    offGrid.forEach((range) =>
      assert.deepEqual(reasons([sheet("S", [{ name: "T", range }])]), [`T: range "${range}" is not a range such as A1:C10 on the table's own sheet`], range),
    );
    assert.equal(tableSetOf([sheet("S", [{ name: "T", range: "XFC1048575:XFD1048576" }])]).tables.get("T")?.lastDataRow, 1_048_575);
  });

  it("skips entries not shaped like a table", () => {
    assert.deepEqual(tableSpecsOf([{ name: "T", range: "A1:B2" }, { name: "U" }, { name: "V", range: "A1:B2", totalsRow: "yes" }, null, "T"]), [
      { name: "T", range: "A1:B2" },
    ]);
    assert.deepEqual(tableSpecsOf({ name: "T" }), []);
    assert.equal(tableSetOf([sheet("S", undefined)]).tables.size, 0);
  });
});
