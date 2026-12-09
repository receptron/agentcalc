// Excel's recorded answers kept as a fixture of `{ id, file, formula, cell, setup, expect }` cases: each
// formula calculated at its cell beside its setup cells, and its answers checked against the recorded ones.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { assertRelativelyClose } from "./closeness.ts";
import { referenceCases } from "./referenceFixture.ts";

type Written = string | number | boolean;
type Expected = Written | Written[][];

export interface RecordedCase {
  id: string;
  file: string;
  formula: string;
  cell: string;
  setup: Record<string, Written>;
  expect: Expected;
  /** The tolerance the source records for the case, where it gives one: relative, absolute below 1. */
  tolerance?: number;
}

/** Whether `value` is an object holding every one of `fields`. */
export const hasRecordedFields = (value: unknown, fields: readonly string[]): boolean =>
  typeof value === "object" && value !== null && fields.every((field) => field in value);

const isRecordedCase = (value: unknown): value is RecordedCase => hasRecordedFields(value, ["id", "formula", "cell", "setup", "expect"]);

/** The cases of `fixtures/<fileName>`. */
export const recordedCases = (fileName: string): RecordedCase[] => referenceCases(fileName, isRecordedCase);

const ADDRESS = /^([A-Z]+)(\d+)$/;
const columnIndex = (letters: string): number => [...letters].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1;

/** The 0-based row and column of an A1-style address. */
export const cellPosition = (address: string): { row: number; col: number } => {
  const [, letters = "A", digits = "1"] = ADDRESS.exec(address) ?? [];
  return { row: Number(digits) - 1, col: columnIndex(letters) };
};

/** A recorded formula, the cell it sits in and the cells written beside it. */
export interface PlacedFormula {
  cell: string;
  formula: string;
  setup: Record<string, Written>;
}

/** Sheet1 calculated with the formula at its cell beside its setup cells, the grid reaching `rows` × `columns` from
 *  the formula's cell, and that cell's place. */
export function calculatedAround(recorded: PlacedFormula, rows: number, columns: number): { calculated: CellValue[][]; at: { row: number; col: number } } {
  const at = cellPosition(recorded.cell);
  const placed = [...Object.entries(recorded.setup), [recorded.cell, recorded.formula] as const].map(([address, value]) =>
    Object.assign(cellPosition(address), { value }),
  );
  const height = Math.max(at.row + rows, ...placed.map(({ row }) => row + 1));
  const width = Math.max(at.col + columns, ...placed.map(({ col }) => col + 1));
  const data = Array.from({ length: height }, () => Array.from({ length: width }, (): { v: Written } => ({ v: "" })));
  placed.forEach(({ row, col, value }) => {
    const cell = data[row]?.[col];
    if (cell) cell.v = value;
  });
  return { calculated: new SpreadsheetEngine().calculateWorkbook([{ name: "Sheet1", data }])[0]?.data ?? [], at };
}

/** A recorded formula and the cells written for it, its place in the grid left to the test. */
export interface GridCase {
  id: string;
  formula: string;
  setup: Record<string, string | number>;
  expect: string | number | boolean;
}

const isGridCase = (value: unknown): value is GridCase => hasRecordedFields(value, ["id", "formula", "setup", "expect"]);

/** The grid cases of `fixtures/<fileName>`. */
export const gridCases = (fileName: string): GridCase[] => referenceCases(fileName, isGridCase);

/** Sheet S, `size` cells square, calculated with the setup cells and the formula at `at`: the formula's answer. */
export function answerInGrid(setup: Record<string, Written>, formula: string, size: number, at: { row: number; col: number }): CellValue {
  const data = Array.from({ length: size }, () => Array.from({ length: size }, (): { v: Written } => ({ v: "" })));
  Object.entries(setup).forEach(([address, value]) => {
    const match = ADDRESS.exec(address);
    const cell = match?.[1] && match[2] ? data[Number(match[2]) - 1]?.[columnIndex(match[1])] : undefined;
    if (cell) cell.v = value;
  });
  const formulaCell = data[at.row]?.[at.col];
  if (formulaCell) formulaCell.v = formula;
  return new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[at.row]?.[at.col] ?? null;
}

const expectedRows = (expect: Expected): Written[][] => (Array.isArray(expect) ? expect : [[expect]]);

/** The cells the recorded formula answers into, the formula at its cell beside its setup cells. */
function answers(recorded: RecordedCase): CellValue[][] {
  const rows = expectedRows(recorded.expect);
  const { calculated, at } = calculatedAround(recorded, rows.length, rows[0]?.length ?? 1);
  return rows.map((row, i) => row.map((_, j) => calculated[at.row + i]?.[at.col + j] ?? ""));
}

function assertAnswer(actual: CellValue, expected: Written, label: string, tolerance?: number): void {
  if (typeof expected === "number") assertRelativelyClose(actual, expected, label, tolerance);
  else assert.equal(actual, expected, label);
}

/** Checks the recorded case's every answer against what the engine calculates. */
export function assertRecordedCase(recorded: RecordedCase): void {
  const actual = answers(recorded);
  expectedRows(recorded.expect).forEach((row, i) =>
    row.forEach((expected, j) => assertAnswer(actual[i]?.[j] ?? "", expected, `${i},${j}`, recorded.tolerance)),
  );
}

/** A suite checking every recorded case of `fixtures/<fileName>`, one test each. */
export const describeRecordedCases = (title: string, fileName: string): Promise<void> =>
  describe(title, () => {
    recordedCases(fileName).forEach((recorded) => {
      it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
    });
  });
