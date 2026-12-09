// VALUECOUNTS, DESCRIBE and CORRMATRIX against pandas itself, over the tables
// tests/tools/generate_table_profile_reference.py drew: every number at a relative error of 1e-9, every
// label exactly, and an error wherever pandas writes NaN (nothing to divide by, as the README says);
// null, a DESCRIBE row that does not apply to its column's kind, is a blank.

import assert from "node:assert/strict";
import { isSpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { closeToPandas, describeReference, isCellTable, pandasReference, tableAnswer } from "./pandasReference.ts";

const NAN = "NaN";

interface ProfileCase {
  formula: "VALUECOUNTS" | "DESCRIBE" | "CORRMATRIX";
  arg?: string;
  values: (number | string | null)[][];
  expected: (number | string | null)[][];
}

const isProfileCase = (value: unknown): value is ProfileCase =>
  typeof value === "object" &&
  value !== null &&
  "formula" in value &&
  "values" in value &&
  isCellTable(value.values) &&
  "expected" in value &&
  isCellTable(value.expected);

const reference = pandasReference("table-profile-reference.json", isProfileCase);

const formulaOf =
  (each: ProfileCase) =>
  (range: string): string =>
    `=${each.formula}(${range}${each.arg === undefined ? "" : `,${each.arg}`})`;

function agrees(actual: CellValue | undefined, expected: number | string | null): boolean {
  if (expected === null) return actual === "";
  if (expected === NAN) return isSpreadsheetError(actual);
  if (typeof expected === "number" && typeof actual === "number") return closeToPandas(actual, expected);
  return actual === expected;
}

describeReference(
  "VALUECOUNTS, DESCRIBE and CORRMATRIX against pandas",
  reference,
  (each) => `${formulaOf(each)("A1:…")} over ${JSON.stringify(each.values)}`,
  (each) => {
    const answers = tableAnswer(formulaOf(each), each.values);
    assert.deepEqual(
      answers.map((row) => row.length),
      each.expected.map((row) => row.length),
      JSON.stringify(answers),
    );
    each.expected.forEach((row, r) =>
      row.forEach((expected, c) => assert.ok(agrees(answers[r]?.[c], expected), `row ${r}, column ${c}: ${String(answers[r]?.[c])} vs ${String(expected)}`)),
    );
  },
);
