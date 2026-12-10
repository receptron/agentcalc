// APPEND against pandas' concat over the tables tests/tools/generate_append_reference.py drew: the
// header and every row exactly (pandas' NaN as a blank cell), #VALUE! where pandas raises, and #CALC!
// where an inner join leaves no column.

import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { appendOver } from "./appendSheets.ts";
import { describeReference, isCellList, isCellTable, pandasReference } from "./pandasReference.ts";

type Cell = number | string | null;

interface AppendCase {
  tables: Cell[][][];
  join: string;
  expected: Cell[][] | "error";
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

const isAppendCase = (value: unknown): value is AppendCase =>
  isRecord(value) &&
  Array.isArray(value["tables"]) &&
  value["tables"].every(isCellTable) &&
  typeof value["join"] === "string" &&
  (value["expected"] === "error" || (Array.isArray(value["expected"]) && value["expected"].every(isCellList)));

/** The answer the case expects, as the engine writes it. */
function expectedGrid({ expected }: AppendCase): CellValue[][] {
  if (expected === "error") return [["#VALUE!"]];
  if ((expected[0] ?? []).length === 0) return [["#CALC!"]];
  return expected.map((row) => row.map((cell) => cell ?? ""));
}

/** A fixture cell as written on a sheet: a text that reads as a number is written as a formula so it stays text. */
const written = (cell: Cell): number | string => {
  if (cell === null) return "";
  return typeof cell === "string" && cell.trim() !== "" && Number.isFinite(Number(cell)) ? `="${cell}"` : cell;
};

/** The calculated grid cut to the expected answer's size, with the cells just past it. */
const cut = (grid: CellValue[][], rows: number, columns: number): CellValue[][] =>
  Array.from({ length: rows + 1 }, (_, r) => Array.from({ length: columns + 1 }, (_cell, c) => grid[r]?.[c] ?? ""));

describeReference(
  "APPEND against pandas",
  pandasReference("append-reference.json", isAppendCase),
  (each) => `${each.tables.length} tables, ${each.join}: ${JSON.stringify(each.tables.map((table) => table[0]))}`,
  (each) => {
    const expected = expectedGrid(each);
    const width = Math.max(...expected.map((row) => row.length));
    const padded = cut(expected, expected.length, width);
    assert.deepEqual(
      cut(
        appendOver(
          each.tables.map((table) => table.map((row) => row.map(written))),
          `,"${each.join}"`,
        ),
        expected.length,
        width,
      ),
      padded,
    );
  },
);
