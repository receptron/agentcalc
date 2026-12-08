// CUMSUM, CUMPROD, FILLNA and INTERPOLATE against pandas itself, over the columns
// tests/tools/generate_series_fill_reference.py drew: every point at a relative error of 1e-9, and
// "#N/A" exactly where pandas writes NaN.

import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { closeToPandas, describeColumnReference, isCellList, pandasReference } from "./pandasReference.ts";

interface SeriesCase {
  formula: "CUMSUM" | "CUMPROD" | "FILLNA" | "INTERPOLATE";
  arg?: string;
  values: (number | null)[];
  expected: (number | string)[];
}

const isSeriesCase = (value: unknown): value is SeriesCase =>
  typeof value === "object" &&
  value !== null &&
  "formula" in value &&
  "values" in value &&
  isCellList(value.values) &&
  "expected" in value &&
  isCellList(value.expected);

const reference = pandasReference("series-fill-reference.json", isSeriesCase);

const formulaOf =
  (each: SeriesCase) =>
  (range: string): string =>
    `=${each.formula}(${range}${each.arg === undefined ? "" : `,${each.arg}`})`;

const agrees = (actual: CellValue | undefined, expected: number | string): boolean =>
  typeof expected === "number" && typeof actual === "number" ? closeToPandas(actual, expected) : actual === expected;

describeColumnReference("CUMSUM, CUMPROD, FILLNA and INTERPOLATE against pandas", reference, formulaOf, (answers, each) => {
  assert.equal(answers.length, each.expected.length, JSON.stringify(answers));
  each.expected.forEach((expected, point) => assert.ok(agrees(answers[point], expected), `point ${point}: ${String(answers[point])} vs ${expected}`));
});
