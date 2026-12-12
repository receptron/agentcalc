// Cases a reference script asked pandas about that join two tables (MERGE, MERGEASOF, MERGE.INTERVAL): both tables on one
// sheet, the formula beside them, and its whole spill compared with pandas' answer.

import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { describeReference, isCellTable, type PandasReference } from "./pandasReference.ts";

type FixtureTable = (number | string | null)[][];

/** Two tables with header rows, and pandas' answer: its header and rows, or the #VALUE! of a refusal. */
export interface TwoTableCase {
  left: FixtureTable;
  right: FixtureTable;
  expected: FixtureTable | "#VALUE!";
}

export const isTwoTableCase = (value: unknown): value is TwoTableCase =>
  typeof value === "object" &&
  value !== null &&
  "left" in value &&
  isCellTable(value.left) &&
  "right" in value &&
  isCellTable(value.right) &&
  "expected" in value &&
  (value.expected === "#VALUE!" || isCellTable(value.expected));

const LETTER_A = "A".charCodeAt(0);
const columnLetter = (column: number): string => String.fromCharCode(LETTER_A + column);
const widthOf = (table: readonly (readonly unknown[])[]): number => table[0]?.length ?? 0;

/** A cell as the sheet holds it: a number written as text ("1") by a formula, as typing it would read a number. */
const written = (cell: number | string | null | undefined): StoredCellValue =>
  typeof cell === "string" && cell !== "" && Number.isFinite(Number(cell)) ? `="${cell}"` : (cell ?? "");

const rowOf = (table: FixtureTable, row: number): StoredCellValue[] => Array.from({ length: widthOf(table) }, (_cell, column) => written(table[row]?.[column]));

/** The sheet: the left table from A1, a blank column, then the right table; blanks where pandas has None. */
function sheetOf(each: TwoTableCase): StoredCellValue[][] {
  const height = Math.max(each.left.length, each.right.length);
  return Array.from({ length: height }, (_row, row) => [...rowOf(each.left, row), "", ...rowOf(each.right, row)]);
}

/** `=NAME(left range,right range,args)` over the sheet sheetOf writes. */
function formulaOf(name: string, each: TwoTableCase, args: string): string {
  const rightStart = widthOf(each.left) + 1;
  const left = `A1:${columnLetter(widthOf(each.left) - 1)}${each.left.length}`;
  const right = `${columnLetter(rightStart)}1:${columnLetter(rightStart + widthOf(each.right) - 1)}${each.right.length}`;
  return `=${name}(${left},${right},${args})`;
}

const expectedOf = (each: TwoTableCase): CellValue[][] =>
  each.expected === "#VALUE!" ? [["#VALUE!"]] : each.expected.map((row) => row.map((cell) => cell ?? ""));

/** What the formula, written beside the sheet, spills over a block one row and one column larger than
 *  `expected`: rows that are wholly blank are kept, and the extra row and column must be blank. */
function spilledBlock(formula: string, rows: StoredCellValue[][], expected: CellValue[][]): CellValue[][] {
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

/** One test per case: `name` called on the case's two tables and `argsOf` the rest, against pandas exactly. */
export function describeTwoTableReference<Case extends TwoTableCase>(
  title: string,
  name: string,
  reference: PandasReference<Case>,
  argsOf: (each: Case) => string,
): void {
  describeReference(
    title,
    reference,
    (each) => `${formulaOf(name, each, argsOf(each))} over ${JSON.stringify(sheetOf(each))}`,
    (each) => {
      const expected = expectedOf(each);
      assert.deepEqual(spilledBlock(formulaOf(name, each, argsOf(each)), sheetOf(each), expected), framed(expected));
    },
  );
}
