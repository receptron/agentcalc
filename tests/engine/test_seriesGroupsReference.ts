// CUMSUM, DIFF, PCTCHANGE, SHIFT and RANKS with by, and CUMCOUNT, against pandas' groupby itself, over the
// grouped columns tests/tools/generate_series_groups_reference.py drew: every point at a relative error
// of 1e-9, and "#N/A" exactly where pandas writes NaN.

import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { closeToPandas, describeReference, isCellList, isCellTable, pandasReference, tableAnswer } from "./pandasReference.ts";

interface GroupCase {
  formula: "CUMSUM" | "DIFF" | "PCTCHANGE" | "SHIFT" | "RANKS" | "CUMCOUNT";
  args: string[];
  keys: (number | string | null)[][];
  values: (number | string | null)[];
  expected: (number | string)[];
}

const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every((each) => typeof each === "string");

const isGroupCase = (value: unknown): value is GroupCase =>
  typeof value === "object" &&
  value !== null &&
  "formula" in value &&
  "args" in value &&
  isStringList(value.args) &&
  "keys" in value &&
  isCellTable(value.keys) &&
  "values" in value &&
  isCellList(value.values) &&
  "expected" in value &&
  isCellList(value.expected);

const reference = pandasReference("series-groups-reference.json", isGroupCase);

const LETTER_A = "A".charCodeAt(0);
const columnLetter = (index: number): string => String.fromCharCode(LETTER_A + index);

/** The formula over the case's table: keys from column A, the values in the column after them. */
function formulaOf(each: GroupCase): string {
  const [width, height] = [each.keys[0]?.length ?? 1, each.keys.length];
  const keys = `A1:${columnLetter(width - 1)}${height}`;
  const values = `${columnLetter(width)}1:${columnLetter(width)}${height}`;
  const leading = each.formula === "CUMCOUNT" ? [keys] : [values];
  const trailing = each.formula === "CUMCOUNT" ? [] : [keys];
  return `=${each.formula}(${[...leading, ...each.args, ...trailing].join(",")})`;
}

const tableOf = (each: GroupCase): (number | string | null)[][] =>
  each.keys.map((key, row) => (each.formula === "CUMCOUNT" ? key : [...key, each.values[row] ?? null]));

const agrees = (actual: CellValue | undefined, expected: number | string): boolean =>
  typeof expected === "number" && typeof actual === "number" ? closeToPandas(actual, expected) : actual === expected;

describeReference(
  "The series functions by group, and CUMCOUNT, against pandas' groupby",
  reference,
  (each) => `${formulaOf(each)} over ${JSON.stringify(tableOf(each))}`,
  (each) => {
    const answers = tableAnswer(() => formulaOf(each), tableOf(each)).flat();
    assert.equal(answers.length, each.expected.length, JSON.stringify(answers));
    each.expected.forEach((expected, point) => assert.ok(agrees(answers[point], expected), `point ${point}: ${String(answers[point])} vs ${expected}`));
  },
);
