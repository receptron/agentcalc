// COVMATRIX against pandas itself, over the tables tests/tools/generate_covariance_matrix_reference.py
// drew: every number at a relative error of 1e-9, and an error wherever pandas writes NaN (nothing to
// divide by, as the README says).

import assert from "node:assert/strict";
import { isSpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { closeToPandas, describeReference, isCellTable, pandasReference, tableAnswer } from "./pandasReference.ts";

const NAN = "NaN";

interface CovarianceCase {
  arg: string;
  values: (number | string | null)[][];
  expected: (number | string)[][];
}

const isCovarianceCase = (value: unknown): value is CovarianceCase =>
  typeof value === "object" &&
  value !== null &&
  "arg" in value &&
  typeof value.arg === "string" &&
  "values" in value &&
  isCellTable(value.values) &&
  "expected" in value &&
  isCellTable(value.expected);

const reference = pandasReference("covmatrix-reference.json", isCovarianceCase);

const formulaOf =
  (each: CovarianceCase) =>
  (range: string): string =>
    `=COVMATRIX(${range}${each.arg === "" ? "" : `,${each.arg}`})`;

const agrees = (actual: CellValue | undefined, expected: number | string): boolean =>
  expected === NAN ? isSpreadsheetError(actual) : typeof expected === "number" && typeof actual === "number" && closeToPandas(actual, expected);

describeReference(
  "COVMATRIX against pandas' cov",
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
      row.forEach((expected, c) => assert.ok(agrees(answers[r]?.[c], expected), `row ${r}, column ${c}: ${String(answers[r]?.[c])} vs ${expected}`)),
    );
  },
);
