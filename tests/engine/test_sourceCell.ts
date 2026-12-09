import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withCellValue } from "../../src/engine/sourceCell.ts";
import { cellsWithTablesWritten } from "../../src/engine/structuredReferences.ts";
import { tableSetOf } from "../../src/engine/tables.ts";
import type { SourceCell } from "../../src/engine/types.ts";

describe("withCellValue", () => {
  it("replaces a cell's value, keeping its format", () => {
    assert.deepEqual(withCellValue({ v: 1, f: "0.00" }, "=A1"), { v: "=A1", f: "0.00" });
    assert.deepEqual(withCellValue({ v: "x" }, 2), { v: 2 });
  });

  it("makes a cell of the value from a plain value, a blank or no cell", () => {
    const plain: (SourceCell | undefined)[] = ["abc", 5, true, false, "", null, undefined];
    assert.deepEqual(
      plain.map((cell) => withCellValue(cell, 7)),
      plain.map(() => ({ v: 7 })),
    );
  });
});

describe("cellsWithTablesWritten over cells written plainly", () => {
  const tables = tableSetOf([{ name: "Data", tables: [{ name: "Sales", range: "A1:B4" }], data: [[{ v: "Region" }, { v: "Amount" }]] }]).tables;

  it("writes a plain formula's structured references as a cell, and leaves other plain cells as they are", () => {
    const cells: SourceCell[][] = [["=SUM(Sales[Amount])", { v: "=COUNTA(Sales[Region])", f: "0.0" }, 5, null, "abc"]];
    const [row] = cellsWithTablesWritten(cells, "Data", tables);
    assert.deepEqual(row, [{ v: "=SUM(B2:B4)" }, { v: "=COUNTA(A2:A4)", f: "0.0" }, 5, null, "abc"]);
  });
});
