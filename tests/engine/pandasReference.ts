// Cases a tests/tools/generate_*_reference.py script asked pandas about, and what the engine answers for them.

import { readFileSync } from "node:fs";
import type { CellValue } from "../../src/engine/types.ts";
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

/** A pandas value as a cell: None (NaN) is a blank cell. */
const asCell = (value: number | string | null): CellValue => value ?? "";

/** What the formula built for range A1:An spills beside `values` written down column A, read as one list. */
export const columnAnswer = (formula: (range: string) => string, values: readonly (number | string | null)[]): CellValue[] =>
  spilledBeside(
    formula(`A1:A${values.length}`),
    values.map((value) => [asCell(value)]),
  ).flat();

/** Whether a fixture field is a list of numbers, blanks (null) and texts. */
export const isCellList = (value: unknown): value is (number | string | null)[] =>
  Array.isArray(value) && value.every((cell) => cell === null || typeof cell === "number" || typeof cell === "string");
