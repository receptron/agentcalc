// The model metrics' answers as the fixtures write them, and the check of a fixture against the
// engine at a relative error of 1e-12.

import { it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { asWritten, isTableCase, type ReferenceCell } from "./referenceTableCase.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

export const RELATIVE_TOLERANCE = 1e-12;

export const answer = (formula: string, rows: StoredCellValue[][] = [[""]]): CellValue[][] => asWritten(spilledBeside(formula, rows));
export const one = (formula: string, rows?: StoredCellValue[][]): CellValue => answer(formula, rows)[0]?.[0] ?? "";

export const near = (actual: CellValue | undefined, expected: ReferenceCell): boolean =>
  typeof expected === "number" && typeof actual === "number" ? Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.abs(expected) : actual === expected;

/** One test per case of the fixture: the engine's spilled answer cell by cell against scikit-learn's. */
export function matchesFixture(file: string): void {
  referenceCases(file, isTableCase).forEach(({ formula, rows, expected }) => {
    it(`${formula} over ${rows.length} rows`, () => {
      const actual = answer(formula, rows);
      const wanted = typeof expected === "string" ? [[expected]] : expected;
      assert.equal(actual.length, wanted.length, `${formula}: ${JSON.stringify(actual)}`);
      wanted.forEach((row, r) =>
        row.forEach((cell, c) => assert.ok(near(actual[r]?.[c], cell), `${formula} [${r},${c}]: ${String(actual[r]?.[c])} vs ${cell}`)),
      );
    });
  });
}
