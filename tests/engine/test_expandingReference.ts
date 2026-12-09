// CUMMAX, CUMMIN, EXPANDING and ROLLING2 against pandas itself, over the columns
// tests/tools/generate_expanding_reference.py drew: every point at a relative error of 1e-9, "#N/A"
// exactly where the window holds fewer than min_periods points, and an error (any code) where pandas
// answers NaN for nothing to divide by.

import assert from "node:assert/strict";
import { isSpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { closeToPandas, describeReference, isCellList, pandasReference } from "./pandasReference.ts";

interface ExpandingCase {
  formula: "CUMMAX" | "CUMMIN" | "EXPANDING" | "ROLLING2";
  function?: string;
  window?: number;
  minPeriods?: number;
  values: number[];
  others?: number[];
  expected: (number | string)[];
}

const isNumberList = (value: unknown): value is number[] => Array.isArray(value) && value.every((each) => typeof each === "number");

const isExpandingCase = (value: unknown): value is ExpandingCase =>
  typeof value === "object" &&
  value !== null &&
  "formula" in value &&
  typeof value.formula === "string" &&
  ["CUMMAX", "CUMMIN", "EXPANDING", "ROLLING2"].includes(value.formula) &&
  "values" in value &&
  isNumberList(value.values) &&
  "expected" in value &&
  isCellList(value.expected);

const reference = pandasReference("expanding-reference.json", isExpandingCase);

/** The case's call over its values in column A and, for ROLLING2, the other series in column B. */
function formulaOf(each: ExpandingCase): string {
  const values = `A1:A${each.values.length}`;
  const minPeriods = each.minPeriods === undefined ? "" : `,${each.minPeriods}`;
  if (each.formula === "EXPANDING") return `=EXPANDING(${values},${each.function ?? ""}${minPeriods})`;
  if (each.formula === "ROLLING2") return `=ROLLING2(${values},B1:B${each.values.length},${each.window ?? ""},${each.function ?? ""}${minPeriods})`;
  return `=${each.formula}(${values})`;
}

const sheetOf = (each: ExpandingCase): StoredCellValue[][] => each.values.map((value, row) => [value, each.others?.[row] ?? ""]);

/** pandas' value at a point: a number, "#N/A" (too few points) or "NaN" (nothing to divide by), which is any error. */
function agrees(actual: CellValue | undefined, expected: number | string): boolean {
  if (typeof expected === "number") return typeof actual === "number" && closeToPandas(actual, expected);
  return expected === "NaN" ? isSpreadsheetError(actual) : actual === expected;
}

describeReference(
  "CUMMAX, CUMMIN, EXPANDING and ROLLING2 against pandas",
  reference,
  (each) => `${formulaOf(each)} over ${JSON.stringify(each.values)}`,
  (each) => {
    const answers = spilledBeside(formulaOf(each), sheetOf(each)).map((row) => row[0]);
    assert.equal(answers.length, each.expected.length, JSON.stringify(answers));
    each.expected.forEach((expected, point) => assert.ok(agrees(answers[point], expected), `point ${point}: ${String(answers[point])} vs ${expected}`));
  },
);
