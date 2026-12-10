// SAMPLE against pandas itself, over the tables, seeds and sizes tests/tools/generate_sample_reference.py
// drew: whole n and fractions (ties rounded to even), with and without replacement, seeds up to 2^32 - 1,
// headers kept, and the samples pandas refuses (#NUM!). The rows pandas drew, in its order, exactly.

import assert from "node:assert/strict";
import { describeReference, isCellTable, pandasReference } from "./pandasReference.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";

type FixtureTable = (number | string | null)[][];

interface SampleCase {
  table: FixtureTable;
  args: string;
  expected: FixtureTable | "#NUM!" | "#CALC!";
}

const isSampleCase = (value: unknown): value is SampleCase =>
  typeof value === "object" &&
  value !== null &&
  "table" in value &&
  isCellTable(value.table) &&
  "args" in value &&
  typeof value.args === "string" &&
  "expected" in value &&
  (value.expected === "#NUM!" || value.expected === "#CALC!" || isCellTable(value.expected));

const LETTER_A = "A".charCodeAt(0);

/** `=SAMPLE(range, args)` over the table written from A1. */
function formulaOf(each: SampleCase): string {
  const width = each.table[0]?.length ?? 1;
  return `=SAMPLE(A1:${String.fromCharCode(LETTER_A + width - 1)}${each.table.length},${each.args})`;
}

const sheetOf = (each: SampleCase): StoredCellValue[][] => each.table.map((row) => row.map((cell) => cell ?? ""));

describeReference(
  "SAMPLE against pandas",
  pandasReference("sample-reference.json", isSampleCase),
  (each) => `${formulaOf(each)} over ${each.table.length} rows`,
  (each) => {
    const expected = typeof each.expected === "string" ? [[each.expected]] : each.expected.map((row) => row.map((cell) => cell ?? ""));
    assert.deepEqual(spilledBeside(formulaOf(each), sheetOf(each)), expected);
  },
);
