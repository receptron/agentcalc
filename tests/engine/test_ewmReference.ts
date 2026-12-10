// EWM against pandas itself, over the columns tests/tools/generate_ewm_reference.py drew: every point at
// a relative error of 1e-9, and "#N/A" exactly where pandas writes NaN.

import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { closeToPandas, describeColumnReference, isCellList, pandasReference } from "./pandasReference.ts";

interface EwmCase {
  values: (number | string | null)[];
  kind: string;
  decay: number;
  statistic: string;
  adjust: boolean;
  min_periods: number | null;
  expected: (number | string | null)[];
}

const isEwmCase = (value: unknown): value is EwmCase =>
  typeof value === "object" &&
  value !== null &&
  "values" in value &&
  isCellList(value.values) &&
  "kind" in value &&
  typeof value.kind === "string" &&
  "decay" in value &&
  typeof value.decay === "number" &&
  "statistic" in value &&
  typeof value.statistic === "string" &&
  "adjust" in value &&
  typeof value.adjust === "boolean" &&
  "min_periods" in value &&
  (value.min_periods === null || typeof value.min_periods === "number") &&
  "expected" in value &&
  isCellList(value.expected);

const reference = pandasReference("ewm-reference.json", isEwmCase);

const formulaOf =
  (each: EwmCase) =>
  (range: string): string => {
    const minPeriods = each.min_periods === null ? "" : `,${each.min_periods}`;
    return `=EWM(${range},${each.decay},"${each.kind}","${each.statistic}",${each.adjust ? "TRUE" : "FALSE"}${minPeriods})`;
  };

const agrees = (actual: CellValue | undefined, expected: number | string | null): boolean =>
  typeof expected === "number" && typeof actual === "number" ? closeToPandas(actual, expected) : actual === expected;

describeColumnReference("EWM against pandas' ewm", reference, formulaOf, (answers, each) => {
  assert.equal(answers.length, each.expected.length, JSON.stringify(answers));
  each.expected.forEach((expected, point) => assert.ok(agrees(answers[point], expected), `point ${point}: ${String(answers[point])} vs ${String(expected)}`));
});
