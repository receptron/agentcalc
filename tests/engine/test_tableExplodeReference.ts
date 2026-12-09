// EXPLODE against pandas itself, over the tables tests/tools/generate_table_explode_reference.py drew:
// every row exactly, a blank where pandas has None, the header row above when the case has one.

import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { describeReference, isCellTable, pandasReference } from "./pandasReference.ts";

interface ExplodeCase {
  column: string;
  delimiter: string;
  header: boolean;
  ignoreEmpty: boolean;
  values: (number | string | null)[][];
  expected: (number | string | null)[][];
}

const isExplodeCase = (value: unknown): value is ExplodeCase =>
  typeof value === "object" &&
  value !== null &&
  "column" in value &&
  typeof value.column === "string" &&
  "delimiter" in value &&
  typeof value.delimiter === "string" &&
  "header" in value &&
  typeof value.header === "boolean" &&
  "ignoreEmpty" in value &&
  typeof value.ignoreEmpty === "boolean" &&
  "values" in value &&
  isCellTable(value.values) &&
  "expected" in value &&
  isCellTable(value.expected);

const reference = pandasReference("table-explode-reference.json", isExplodeCase);

const formulaOf =
  (each: ExplodeCase) =>
  (range: string): string =>
    `=EXPLODE(${range},${each.column},"${each.delimiter}",${String(each.header).toUpperCase()},${String(each.ignoreEmpty).toUpperCase()})`;

/** The table written on the sheet: a header row h1, h2, … above the values when the case has one. */
const sheetRows = (each: ExplodeCase): (number | string | null)[][] =>
  each.header ? [(each.values[0] ?? []).map((_cell, column) => `h${column + 1}`), ...each.values] : each.values;

const LETTER_A = "A".charCodeAt(0);

/** What the formula built for the table's range spills beside it on sheet S, the whole block: its size is
 *  read from ROWS and COLUMNS of the same formula on sheet T, so a row of blanks inside the spill is kept. */
function wholeSpill(formula: (range: string) => string, rows: (number | string | null)[][]): CellValue[][] {
  const width = rows[0]?.length ?? 1;
  const range = `S!A1:${String.fromCharCode(LETTER_A + width - 1)}${rows.length}`;
  const body = formula(range).slice(1);
  const data = rows.map((row, at) => [...row, "", at === 0 ? formula(range) : ""].map((v) => ({ v: v ?? "" })));
  const size = [[{ v: `=ROWS(${body})` }, { v: `=COLUMNS(${body})` }]];
  const [sheet, sizes] = new SpreadsheetEngine().calculateWorkbook([
    { name: "S", data },
    { name: "T", data: size },
  ]);
  const [height = 0, across = 0] = (sizes?.data[0] ?? []).map(Number);
  return (sheet?.data ?? []).slice(0, height).map((row) => row.slice(width + 1, width + 1 + across));
}

const expectedAnswer = (each: ExplodeCase): CellValue[][] => each.expected.map((row) => row.map((cell) => cell ?? ""));

describeReference(
  "EXPLODE against pandas str.split then explode",
  reference,
  (each) => `${formulaOf(each)("A1:…")} over ${JSON.stringify(sheetRows(each))}`,
  (each) => assert.deepEqual(wholeSpill(formulaOf(each), sheetRows(each)), expectedAnswer(each)),
);
