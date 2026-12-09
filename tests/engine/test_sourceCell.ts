import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withCellValue } from "../../src/engine/sourceCell.ts";
import { cellsWithTablesWritten } from "../../src/engine/structuredReferences.ts";
import { tableSetOf } from "../../src/engine/tables.ts";
import type { SourceCell, StoredCellValue } from "../../src/engine/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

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

const SOURCE_SEED = Number(process.env["SOURCE_CELL_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_CELLS = 2000;
const WRITTEN: StoredCellValue[] = ["", "abc", "=A1+1", "=SUM(Sales[Amount])", "=COUNTA(Sales[Region])", 0, 5, -2.5, true, false];
const FORMATS = ["0.00", "0%"];

/** A cell as a sheet may be written: a plain value, null, or a cell with or without a value and format. */
function generatedCell(random: Random): SourceCell {
  if (random() < 0.4) return random() < 0.2 ? null : pick(random, WRITTEN);
  const v = random() < 0.8 ? pick(random, WRITTEN) : undefined;
  const f = random() < 0.4 ? pick(random, FORMATS) : undefined;
  return { ...(v === undefined ? {} : { v }), ...(f === undefined ? {} : { f }) };
}

const formatOf = (cell: SourceCell | undefined): string | undefined => (typeof cell === "object" && cell !== null ? cell.f : undefined);
const valueOf = (cell: SourceCell | undefined): StoredCellValue | undefined => (typeof cell === "object" ? (cell?.v ?? undefined) : cell);

describe(`cells written plainly or as cells, over generated cells (seed ${SOURCE_SEED})`, () => {
  const random = seededRandom(SOURCE_SEED);
  const cells = Array.from({ length: GENERATED_CELLS }, () => generatedCell(random));

  it("withCellValue holds the new value and keeps a cell's format", () => {
    cells.forEach((cell) => {
      const written = withCellValue(cell, 7);
      assert.deepEqual([written.v, written.f], [7, formatOf(cell)], `seed ${SOURCE_SEED}: ${JSON.stringify(cell)}`);
    });
  });

  it("cellsWithTablesWritten writes a formula alike whether it is written plainly or as a cell", () => {
    const tables = tableSetOf([{ name: "Data", tables: [{ name: "Sales", range: "A1:B4" }], data: [[{ v: "Region" }, { v: "Amount" }]] }]).tables;
    const [asWritten] = cellsWithTablesWritten([cells], "Data", tables);
    const [asCells] = cellsWithTablesWritten([cells.map((cell) => withCellValue(cell, valueOf(cell) ?? ""))], "Data", tables);
    cells.forEach((cell, at) => {
      const value = valueOf(cell);
      const isFormula = typeof value === "string" && value.startsWith("=");
      const expected = isFormula ? valueOf(asCells?.[at]) : value;
      assert.deepEqual(valueOf(asWritten?.[at]), expected, `seed ${SOURCE_SEED}: ${JSON.stringify(cell)}`);
      if (!isFormula) assert.equal(asWritten?.[at], cell, "a cell holding no formula is left as it is");
    });
  });
});
