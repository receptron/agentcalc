// A sheet's `dataTables` read as Excel's Data Table dialog takes them, and each table's geometry (#1091).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DATA_TABLE_LIMITS, readDataTables, substitutionCount, substitutionsOf, type DataTable } from "../../src/engine/dataTables.ts";
import { storedFormOf, withTablesFor } from "../../src/engine/dataTableFill.ts";
import { SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";

const only = (raw: unknown): DataTable => {
  const { tables, problems } = readDataTables([raw]);
  assert.deepEqual(problems, []);
  const table = tables[0];
  if (table === undefined) throw new Error("no table read");
  return table;
};

const problemOf = (raw: unknown): string => (readDataTables([raw]).problems[0] ?? "").replace("data table 1: ", "");

describe("readDataTables", () => {
  it("reads a block and its input cells, `$` dropped, upper-cased, corners in any order", () => {
    const table = only({ range: "$d$5:c2", rowInput: "$B$4", columnInput: "b3" });
    assert.equal(table.range, "C2:D5");
    assert.deepEqual(table.block, { top: 1, left: 2, bottom: 4, right: 3 });
    assert.deepEqual(
      [table.rowInput, table.columnInput],
      [
        { row: 3, col: 1 },
        { row: 2, col: 1 },
      ],
    );
  });

  it("reads nothing from nothing, and names a list that is no list", () => {
    assert.deepEqual(readDataTables(undefined), { tables: [], problems: [] });
    assert.deepEqual(readDataTables(null), { tables: [], problems: [] });
    assert.deepEqual(readDataTables({ range: "A1:B2" }), { tables: [], problems: ['"dataTables" must be a list'] });
  });

  it("names each entry it leaves out, and keeps the others", () => {
    const { tables, problems } = readDataTables([{ range: "A1:B3", columnInput: "C1" }, 5, { range: "A1:B3", columnInput: "C1" }]);
    assert.equal(tables.length, 2);
    assert.deepEqual(problems, ["data table 2: it is not an object"]);
  });

  it("refuses a block that is not one on this sheet with two rows and two columns", () => {
    const block = '"range" must be a block on this sheet, such as "C2:D5"';
    [undefined, 3, "", "A1", "Model!A1:B3", "A1:B", "A0:B2", "A1:XFE2", "A1:B1048577"].forEach((range) =>
      assert.equal(problemOf({ range, columnInput: "Z1" }), block, String(range)),
    );
    ["A1:A5", "A1:E1"].forEach((range) => assert.equal(problemOf({ range, columnInput: "Z1" }), '"range" must span at least two rows and two columns'));
  });

  it("refuses a table with more results than the bound, and takes one at it", () => {
    const rows = DATA_TABLE_LIMITS.results + 1;
    assert.equal(only({ range: `A1:B${rows}`, columnInput: "C1" }).range, `A1:B${rows}`);
    assert.match(problemOf({ range: `A1:B${rows + 1}`, columnInput: "C1" }), /holds 1025 results; a table holds at most 1024/);
  });

  it("refuses input cells that are missing, not one cell, the same cell, or inside the block", () => {
    assert.equal(problemOf({ range: "A1:B3" }), 'give "rowInput", "columnInput" or both');
    assert.equal(problemOf({ range: "A1:B3", rowInput: "C1:C2" }), '"rowInput" must be one cell on this sheet, such as "B3"');
    assert.equal(problemOf({ range: "A1:B3", columnInput: "Model!C1" }), '"columnInput" must be one cell on this sheet, such as "B3"');
    assert.equal(problemOf({ range: "A1:B3", columnInput: 7 }), '"columnInput" must be one cell on this sheet, such as "B3"');
    assert.equal(problemOf({ range: "A1:B3", rowInput: "C1", columnInput: "$C$1" }), '"rowInput" and "columnInput" must be different cells');
    assert.equal(problemOf({ range: "A1:B3", columnInput: "A2" }), "the input cell A2 lies inside the table");
  });
});

describe("substitutionsOf", () => {
  it("a column input: one calculation per row, each result reading the formula above it", () => {
    const table = only({ range: "C2:E4", columnInput: "B3" });
    const subs = substitutionsOf(table);
    assert.equal(subs.length, substitutionCount(table));
    assert.deepEqual(subs[1], {
      inputs: [{ cell: { row: 2, col: 1 }, from: { row: 3, col: 2 } }],
      reads: [
        { result: { row: 3, col: 3 }, formula: { row: 1, col: 3 } },
        { result: { row: 3, col: 4 }, formula: { row: 1, col: 4 } },
      ],
    });
  });

  it("a row input: one calculation per column, each result reading the formula on its left", () => {
    const table = only({ range: "C2:E4", rowInput: "B3" });
    const subs = substitutionsOf(table);
    assert.equal(subs.length, substitutionCount(table));
    assert.deepEqual(subs[0], {
      inputs: [{ cell: { row: 2, col: 1 }, from: { row: 1, col: 3 } }],
      reads: [
        { result: { row: 2, col: 3 }, formula: { row: 2, col: 2 } },
        { result: { row: 3, col: 3 }, formula: { row: 3, col: 2 } },
      ],
    });
  });

  it("two inputs: one calculation per result, the row's value and the column's, the corner read", () => {
    const table = only({ range: "C2:E4", rowInput: "B4", columnInput: "B3" });
    const subs = substitutionsOf(table);
    assert.equal(subs.length, substitutionCount(table));
    assert.equal(subs.length, 4);
    assert.deepEqual(subs[1], {
      inputs: [
        { cell: { row: 3, col: 1 }, from: { row: 1, col: 4 } },
        { cell: { row: 2, col: 1 }, from: { row: 2, col: 2 } },
      ],
      reads: [{ result: { row: 2, col: 4 }, formula: { row: 1, col: 2 } }],
    });
  });
});

describe("storedFormOf", () => {
  it("stores numbers and logicals as themselves, text and errors as a formula giving them, nothing as blank", () => {
    assert.equal(storedFormOf(0.1 + 0.2), 0.1 + 0.2);
    assert.equal(storedFormOf(Number.NaN), "=#NUM!");
    assert.equal(storedFormOf(false), false);
    assert.equal(storedFormOf('say "hi"'), '="say ""hi"""');
    assert.equal(storedFormOf(""), '=""');
    assert.equal(storedFormOf(new SpreadsheetError("#N/A")), "=#N/A");
    assert.equal(storedFormOf(undefined), "");
    assert.equal(storedFormOf(null), "");
  });
});

describe("withTablesFor", () => {
  const never = (): never => {
    throw new Error("calculated");
  };

  it("hands back the very sheets it was given when none draws a table, calculating nothing", () => {
    const sheet = { name: "S", data: [[1]] };
    const sheets = [sheet, { name: "T", data: [], dataTables: [] }];
    const given = withTablesFor(sheet, sheets, false, never);
    assert.equal(given.sheet, sheet);
    assert.equal(given.allSheets, sheets);
    assert.equal(withTablesFor(sheet, undefined, true, never).allSheets, undefined);
  });

  it("fills a list of sheets once, whichever of its sheets is calculated", () => {
    const table = readDataTables([{ range: "A1:B2", columnInput: "C1" }]).tables;
    const sheets = [
      { name: "S", data: [[null, { v: "=C1" }], [5]], dataTables: table },
      { name: "T", data: [] },
    ];
    const calls = { count: 0 };
    const calculate = (): unknown[][] => {
      calls.count += 1;
      return [[null, 5], [5]];
    };
    const [first, second] = sheets.map((sheet) => withTablesFor(sheet, sheets, false, calculate));
    assert.equal(first?.allSheets, second?.allSheets);
    assert.equal(calls.count, 2);
    assert.deepEqual(first?.sheet.data[1]?.[1], { v: 5 });
  });
});
