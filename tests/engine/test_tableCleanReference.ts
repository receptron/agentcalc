// DROPNA and DUPLICATED against pandas itself, over the tables tests/tools/generate_table_clean_reference.py
// drew: every kept row and every flag exactly, a blank where pandas has None, and #CALC! (or the header
// alone) where pandas keeps no row.

import assert from "node:assert/strict";
import { CALC_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { describeReference, isCellTable, pandasReference, tableAnswer } from "./pandasReference.ts";

interface CleanCase {
  formula: "DROPNA" | "DUPLICATED";
  arg: string;
  header: boolean;
  values: (number | string | null)[][];
  expected: (number | string | null)[][] | boolean[][];
}

const isFlagTable = (value: unknown): value is boolean[][] =>
  Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === "boolean"));

const isCleanCase = (value: unknown): value is CleanCase =>
  typeof value === "object" &&
  value !== null &&
  "formula" in value &&
  (value.formula === "DROPNA" || value.formula === "DUPLICATED") &&
  "arg" in value &&
  typeof value.arg === "string" &&
  "header" in value &&
  typeof value.header === "boolean" &&
  "values" in value &&
  isCellTable(value.values) &&
  "expected" in value &&
  (isCellTable(value.expected) || isFlagTable(value.expected));

const reference = pandasReference("table-clean-reference.json", isCleanCase);

const formulaOf =
  (each: CleanCase) =>
  (range: string): string =>
    `=${each.formula}(${range}${each.arg === "" ? "" : `,${each.arg}`})`;

const headerOf = (each: CleanCase): string[] => (each.values[0] ?? []).map((_cell, column) => `h${column + 1}`);

/** The table written on the sheet: the header row above the values when the case has one. */
const sheetRows = (each: CleanCase): (number | string | null)[][] => (each.header ? [headerOf(each), ...each.values] : each.values);

/** What the engine should spill: pandas' rows (None a blank), the header above them; no row is #CALC!. */
function expectedAnswer(each: CleanCase): CellValue[][] {
  const rows: CellValue[][] = each.expected.map((row: (number | string | boolean | null)[]) => row.map((cell) => cell ?? ""));
  if (each.header) return [headerOf(each), ...rows];
  return rows.length === 0 ? [[CALC_ERROR.code]] : rows;
}

describeReference(
  "DROPNA and DUPLICATED against pandas",
  reference,
  (each) => `${formulaOf(each)("A1:…")} over ${JSON.stringify(sheetRows(each))}`,
  (each) => assert.deepEqual(tableAnswer(formulaOf(each), sheetRows(each)), expectedAnswer(each)),
);
