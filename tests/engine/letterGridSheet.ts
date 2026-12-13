// A small sheet addressed by one column letter and a row (`A1` to `Z12`), and the checks a rewrite of written
// formulas shares: what it leaves alone stays as written.

import { it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { expression } from "./formulaGenerator.ts";
import { seededRandom } from "./seededRandom.ts";

export type Placed = Readonly<Record<string, string | number>>;

export const COLUMN_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const SHEET_ROWS = 12;
const SHEET_COLUMNS = 26;

const emptyGrid = (): { v: string | number | null }[][] =>
  Array.from({ length: SHEET_ROWS }, () => Array.from({ length: SHEET_COLUMNS }, (): { v: string | number | null } => ({ v: null })));

const position = (ref: string): { row: number; col: number } => ({ row: Number(ref.slice(1)) - 1, col: COLUMN_LETTERS.indexOf(ref.charAt(0)) });

/** The sheet's rows with `placed` written into their cells. */
export function filled(placed: Placed): { v: string | number | null }[][] {
  const data = emptyGrid();
  Object.entries(placed).forEach(([ref, value]) => {
    const { row, col } = position(ref);
    const line = data[row];
    if (line === undefined || col < 0) throw new Error(`no cell ${ref} in the test sheet`);
    line[col] = { v: value };
  });
  return data;
}

/** What the formula at `at` answers in its own cell, on a sheet holding `placed`. */
export function answer(placed: Placed, formula: string, at = "Z1"): CellValue {
  const grid = new SpreadsheetEngine().calculate({ name: "S", data: filled({ ...placed, [at]: formula }) }).data;
  const { row, col } = position(at);
  return grid[row]?.[col] ?? null;
}

/** One test per `untouched` formula, and one over `count` generated formulas, that `rewrite` leaves each as written. */
export function itLeavesAsWritten(rewrite: (formula: string) => string, untouched: readonly string[], seed: number, count: number): void {
  untouched.forEach((written) => {
    it(`${JSON.stringify(written)} is left as written`, () => assert.equal(rewrite(written), written));
  });
  it(`leaves every generated formula without one as written (seed ${seed})`, () => {
    const random = seededRandom(seed);
    Array.from({ length: count }, () => expression(random)).forEach((formula) => assert.equal(rewrite(formula), formula, formula));
  });
}
