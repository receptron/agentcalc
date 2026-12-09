// MERGE against pandas itself, over the pairs of tables tests/tools/generate_table_merge_reference.py drew:
// one to three keys, keys repeated and missing, 1 beside "1", blank keys, suffixes, and the merges pandas
// refuses (#VALUE!). Every header and cell exactly, a blank where pandas has None.

import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { describeReference, isCellTable, pandasReference } from "./pandasReference.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";

interface MergeCase {
  left: (number | string | null)[][];
  right: (number | string | null)[][];
  keys: string;
  rest: string;
  expected: (number | string | null)[][] | "#VALUE!";
}

const isMergeCase = (value: unknown): value is MergeCase =>
  typeof value === "object" &&
  value !== null &&
  "left" in value &&
  isCellTable(value.left) &&
  "right" in value &&
  isCellTable(value.right) &&
  "keys" in value &&
  typeof value.keys === "string" &&
  "rest" in value &&
  typeof value.rest === "string" &&
  "expected" in value &&
  (value.expected === "#VALUE!" || isCellTable(value.expected));

const reference = pandasReference("table-merge-reference.json", isMergeCase);

const LETTER_A = "A".charCodeAt(0);
const columnLetter = (column: number): string => String.fromCharCode(LETTER_A + column);
const widthOf = (table: readonly (readonly unknown[])[]): number => table[0]?.length ?? 0;

/** A cell as the sheet holds it: a number written as text ("1") by a formula, as typing it would read a number. */
const written = (cell: number | string | null | undefined): CellValue =>
  typeof cell === "string" && cell !== "" && Number.isFinite(Number(cell)) ? `="${cell}"` : (cell ?? "");

/** The sheet: the left table from A1, a blank column, then the right table; blanks where pandas has None. */
const rowOf = (table: (number | string | null)[][], row: number): CellValue[] =>
  Array.from({ length: widthOf(table) }, (_cell, column) => written(table[row]?.[column]));

function sheetOf(each: MergeCase): CellValue[][] {
  const height = Math.max(each.left.length, each.right.length);
  return Array.from({ length: height }, (_row, row) => [...rowOf(each.left, row), "", ...rowOf(each.right, row)]);
}

function formulaOf(each: MergeCase): string {
  const rightStart = widthOf(each.left) + 1;
  const left = `A1:${columnLetter(widthOf(each.left) - 1)}${each.left.length}`;
  const right = `${columnLetter(rightStart)}1:${columnLetter(rightStart + widthOf(each.right) - 1)}${each.right.length}`;
  return `=MERGE(${left},${right},${each.keys}${each.rest === "" ? "" : `,${each.rest}`})`;
}

const expectedOf = (each: MergeCase): CellValue[][] =>
  each.expected === "#VALUE!" ? [["#VALUE!"]] : each.expected.map((row) => row.map((cell) => cell ?? ""));

/** What the formula, written beside the sheet, spills over a block one row and one column larger than
 *  `expected`: rows that are wholly blank are kept, and the extra row and column must be blank. */
function spilledBlock(formula: string, rows: CellValue[][], expected: CellValue[][]): CellValue[][] {
  const width = rows[0]?.length ?? 0;
  const data = rows.map((row, r) => [...row, "", r === 0 ? formula : ""].map((v) => ({ v })));
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  const columns = (expected[0]?.length ?? 0) + 1;
  return Array.from({ length: expected.length + 1 }, (_row, row) =>
    Array.from({ length: columns }, (_cell, column) => sheet?.data[row]?.[width + 1 + column] ?? ""),
  );
}

/** `expected` with a blank row below and a blank column beside, as spilledBlock reads it. */
const framed = (expected: CellValue[][]): CellValue[][] =>
  [...expected, expected[0] ?? []].map((row, at) => row.map((cell) => (at === expected.length ? "" : cell)).concat(""));

describeReference(
  "MERGE against pandas",
  reference,
  (each) => `${formulaOf(each)} over ${JSON.stringify(sheetOf(each))}`,
  (each) => assert.deepEqual(spilledBlock(formulaOf(each), sheetOf(each), expectedOf(each)), framed(expectedOf(each))),
);
