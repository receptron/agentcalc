// Comparing a spilled summary (OLS, LOGIT and the like) with a statsmodels fixture's table: numbers
// to a relative tolerance over an absolute floor, anything else exactly.

import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject, isRows, type ReferenceCell } from "./referenceTableCase.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

const RELATIVE_TOLERANCE = 1e-9;
// statsmodels' pseudo-inverse leaves a coefficient that is 0.6 as 0.599999999999999.
const ABSOLUTE_FLOOR = 1e-12;

export const isClose = (actual: unknown, expected: number, tolerance = RELATIVE_TOLERANCE, floor = ABSOLUTE_FLOOR): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.abs(expected) + floor;

const sameCell = (actual: CellValue | undefined, expected: unknown, tolerance: number): boolean =>
  typeof expected === "number" ? isClose(actual, expected, tolerance) : actual === expected;

/** What `formula` spills beside `rows` matches `expected` row for row, cell for cell. */
export function expectTable(formula: string, rows: StoredCellValue[][], expected: unknown[][], tolerance = RELATIVE_TOLERANCE): void {
  const answer = spilledBeside(formula, rows);
  assert.equal(answer.length, expected.length, `${formula}: ${answer.length} rows`);
  expected.forEach((row, r) =>
    row.forEach((cell, c) => assert.ok(sameCell(answer[r]?.[c], cell, tolerance), `${formula} [${r},${c}]: ${String(answer[r]?.[c])} vs ${String(cell)}`)),
  );
}

/** A fixture case: a formula over rows, and the table statsmodels answers. */
export interface SummaryCase {
  formula: string;
  rows: ReferenceCell[][];
  expected: ReferenceCell[][];
}

const isSummaryCase = (value: unknown): value is SummaryCase =>
  isObject(value) && typeof Reflect.get(value, "formula") === "string" && isRows(Reflect.get(value, "rows")) && isRows(Reflect.get(value, "expected"));

/** The cases of `fixtures/<fileName>`, each a summary case. */
export const summaryCases = (fileName: string): SummaryCase[] => referenceCases(fileName, isSummaryCase);
