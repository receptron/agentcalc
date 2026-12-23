// Cases a tests/tools/generate_*_reference.py script asked pandas about, and what the engine answers for them.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";

/** A fixture written by a reference script: the seed it drew from, and its cases. */
export interface PandasReference<Case> {
  seed: number;
  cases: Case[];
}

/** The cases of tests/engine/fixtures/`fileName` that `isCase` accepts; a fixture of another shape has none. */
export function pandasReference<Case>(fileName: string, isCase: (value: unknown) => value is Case): PandasReference<Case> {
  const parsed: unknown = JSON.parse(readFileSync(new URL(`./fixtures/${fileName}`, import.meta.url), "utf8"));
  if (typeof parsed !== "object" || parsed === null || !("seed" in parsed) || !("cases" in parsed)) return { seed: Number.NaN, cases: [] };
  const cases = Array.isArray(parsed.cases) ? parsed.cases.filter(isCase) : [];
  return { seed: Number(parsed.seed), cases };
}

const LETTER_A = "A".charCodeAt(0);
const RELATIVE_TOLERANCE = 1e-9;

/** Whether a calculated number matches pandas' at a relative error of 1e-9 (absolute near 0). */
export const closeToPandas = (actual: number, expected: number): boolean => Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.max(1, Math.abs(expected));

/** A number within pandas' tolerance of an expected number; anything else exactly the expected value. */
export const agreesWithPandas = (actual: unknown, expected: unknown): boolean =>
  typeof expected === "number" && typeof actual === "number" ? closeToPandas(actual, expected) : actual === expected;

/** One test per fixture case, named by `name`, under a suite titled with the fixture's seed. */
export function describeReference<Case>(title: string, reference: PandasReference<Case>, name: (each: Case) => string, check: (each: Case) => void): void {
  describe(`${title} (seed ${reference.seed})`, () => {
    it("has the fixture's cases", () => assert.ok(reference.cases.length > 0));
    reference.cases.forEach((each, index) => {
      it(`case ${index}: ${name(each)}`, () => check(each));
    });
  });
}

/** The answer has the expected table's shape, and each of its cells `agrees` with pandas' cell. */
export function assertTableAgrees<Expected>(
  answers: readonly (readonly CellValue[])[],
  expected: readonly (readonly Expected[])[],
  agrees: (actual: CellValue | undefined, expected: Expected) => boolean,
): void {
  assert.deepEqual(
    answers.map((row) => row.length),
    expected.map((row) => row.length),
    JSON.stringify(answers),
  );
  expected.forEach((row, r) =>
    row.forEach((cell, c) => assert.ok(agrees(answers[r]?.[c], cell), `row ${r}, column ${c}: ${String(answers[r]?.[c])} vs ${String(cell)}`)),
  );
}

/** A pandas value as a cell: None (NaN) is a blank cell. */
const asCell = (value: number | string | null): StoredCellValue => value ?? "";

/** What the formula built for range A1:An spills beside `values` written down column A, read as one list. */
const columnAnswer = (formula: (range: string) => string, values: readonly (number | string | null)[]): CellValue[] =>
  tableAnswer(
    formula,
    values.map((value) => [value]),
  ).flat();

/** What the formula built for the table's range (from A1) spills beside the table, row by row. */
export function tableAnswer(formula: (range: string) => string, rows: readonly (readonly (number | string | null)[])[]): CellValue[][] {
  const width = rows[0]?.length ?? 1;
  const corner = `${String.fromCharCode(LETTER_A + width - 1)}${rows.length}`;
  return spilledBeside(
    formula(`A1:${corner}`),
    rows.map((row) => row.map(asCell)),
  );
}

/** Whether a fixture field is a table: a list of rows of numbers, blanks (null) and texts. */
export const isCellTable = (value: unknown): value is (number | string | null)[][] => Array.isArray(value) && value.every(isCellList);

/** Whether a fixture field is a list of numbers, blanks (null) and texts. */
export const isCellList = (value: unknown): value is (number | string | null)[] =>
  Array.isArray(value) && value.every((cell) => cell === null || typeof cell === "number" || typeof cell === "string");

/** Whether a fixture field is a list of numbers only. */
export const isNumberList = (value: unknown): value is number[] => Array.isArray(value) && value.every((each) => typeof each === "number");

/** One test per case of a fixture of columns: `check` gets what the case's formula spills beside its values. */
export function describeColumnReference<Case extends { values: (number | string | null)[] }>(
  title: string,
  reference: PandasReference<Case>,
  formulaOf: (each: Case) => (range: string) => string,
  check: (answers: CellValue[], each: Case) => void,
): void {
  describeReference(
    title,
    reference,
    (each) => `${formulaOf(each)("A1:An")} over ${JSON.stringify(each.values)}`,
    (each) => check(columnAnswer(formulaOf(each), each.values), each),
  );
}
