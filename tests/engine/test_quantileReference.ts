// QUANTILE against numpy's quantile, and RANKS' pct against pandas' rank(pct=True), over the columns
// tests/tools/generate_quantile_reference.py drew: every answer at a relative error of 1e-9, and the
// error exactly where the fixture has one.

import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { closeToPandas, describeColumnReference, isCellList, isNumberList, pandasReference } from "./pandasReference.ts";

interface QuantileCase {
  function: "QUANTILE";
  values: (number | string | null)[];
  q: [number, number][];
  method: string;
  expected: (number | string | null)[];
}

interface RankCase {
  function: "RANKS";
  values: (number | string | null)[];
  method: string;
  ascending: boolean;
  by: number[] | null;
  expected: (number | string | null)[];
}

const hasValuesAndExpected = (value: unknown): value is { values: unknown; expected: unknown; method: unknown } =>
  typeof value === "object" && value !== null && "values" in value && "expected" in value && "method" in value;

const isQuantileCase = (value: unknown): value is QuantileCase =>
  hasValuesAndExpected(value) &&
  "function" in value &&
  value.function === "QUANTILE" &&
  isCellList(value.values) &&
  isCellList(value.expected) &&
  typeof value.method === "string" &&
  "q" in value &&
  Array.isArray(value.q) &&
  value.q.every((fraction) => isNumberList(fraction) && fraction.length === 2);

const isRankCase = (value: unknown): value is RankCase =>
  hasValuesAndExpected(value) &&
  "function" in value &&
  value.function === "RANKS" &&
  isCellList(value.values) &&
  isCellList(value.expected) &&
  typeof value.method === "string" &&
  "ascending" in value &&
  typeof value.ascending === "boolean" &&
  "by" in value &&
  (value.by === null || isNumberList(value.by));

const FIXTURE = "quantile-reference.json";

const columnLiteral = (numbers: readonly number[]): string => `{${numbers.join(";")}}`;

// q as numerators over denominators, which the engine divides to numpy's doubles: a literal is read to
// 15 digits, as Excel reads it, which would move k/n off the breakpoint it is.
const quantilesOf = (fractions: readonly [number, number][]): string =>
  `${columnLiteral(fractions.map(([numerator]) => numerator))}/${columnLiteral(fractions.map(([, denominator]) => denominator))}`;

const agrees = (actual: CellValue | undefined, expected: number | string | null): boolean =>
  typeof expected === "number" && typeof actual === "number" ? closeToPandas(actual, expected) : actual === expected;

const assertAgrees = (answers: CellValue[], expected: readonly (number | string | null)[]): void => {
  assert.equal(answers.length, expected.length, JSON.stringify(answers));
  expected.forEach((cell, point) => assert.ok(agrees(answers[point], cell), `point ${point}: ${String(answers[point])} vs ${String(cell)}`));
};

describeColumnReference(
  "QUANTILE against numpy's quantile",
  pandasReference(FIXTURE, isQuantileCase),
  (each) => (range) => `=QUANTILE(${range},${quantilesOf(each.q)},"${each.method}")`,
  (answers, each) => assertAgrees(answers.slice(0, each.q.length), each.expected),
);

describeColumnReference(
  "RANKS' pct against pandas' rank(pct=True)",
  pandasReference(FIXTURE, isRankCase),
  (each) => (range) => `=RANKS(${range},"${each.method}",${each.ascending ? "TRUE" : "FALSE"},${each.by ? columnLiteral(each.by) : ""},TRUE)`,
  (answers, each) => assertAgrees(answers, each.expected),
);
