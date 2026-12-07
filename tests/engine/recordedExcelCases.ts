// Excel's recorded answers kept as a fixture of `{ id, file, formula, cell, setup, expect }` cases: each
// formula calculated at its cell beside its setup cells, and its answers checked against the recorded ones.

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

const isRecordedCase = (value: unknown): value is RecordedCase =>
  typeof value === "object" && value !== null && "id" in value && "formula" in value && "cell" in value && "setup" in value && "expect" in value;

/** The cases of `fixtures/<fileName>`. */
export const recordedCases = (fileName: string): RecordedCase[] => referenceCases(fileName, isRecordedCase);

const ADDRESS = /^([A-Z]+)(\d+)$/;
const columnIndex = (letters: string): number => [...letters].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1;
const position = (address: string): { row: number; col: number } => {
  const [, letters = "A", digits = "1"] = ADDRESS.exec(address) ?? [];
  return { row: Number(digits) - 1, col: columnIndex(letters) };
};

const expectedRows = (expect: Expected): Written[][] => (Array.isArray(expect) ? expect : [[expect]]);

/** The cells the recorded formula answers into, the formula at its cell beside its setup cells. */
function answers(recorded: RecordedCase): CellValue[][] {
  const at = position(recorded.cell);
  const rows = expectedRows(recorded.expect);
  const placed = [...Object.entries(recorded.setup), [recorded.cell, recorded.formula] as const].map(([address, value]) =>
    Object.assign(position(address), { value }),
  );
  const height = Math.max(at.row + rows.length, ...placed.map(({ row }) => row + 1));
  const width = Math.max(at.col + (rows[0]?.length ?? 1), ...placed.map(({ col }) => col + 1));
  const data = Array.from({ length: height }, () => Array.from({ length: width }, (): { v: Written } => ({ v: "" })));
  placed.forEach(({ row, col, value }) => {
    const cell = data[row]?.[col];
    if (cell) cell.v = value;
  });
  const calculated = new SpreadsheetEngine().calculateWorkbook([{ name: "Sheet1", data }])[0]?.data ?? [];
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
