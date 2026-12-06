// COUNTIF-family criteria that is or names a logical or an error value, against Excel's recorded answers
// (tests/engine/fixtures/criteria-logical-error-excel.json): each recorded formula at its cell beside its setup cells.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { assertRelativelyClose } from "./closeness.ts";
import { referenceCases } from "./referenceFixture.ts";

type Written = string | number | boolean;
type Expected = Written | Written[][];

interface RecordedCase {
  id: string;
  file: string;
  formula: string;
  cell: string;
  setup: Record<string, Written>;
  expect: Expected;
}

const isRecordedCase = (value: unknown): value is RecordedCase =>
  typeof value === "object" && value !== null && "id" in value && "formula" in value && "cell" in value && "setup" in value && "expect" in value;

const RECORDED_CASES = referenceCases("criteria-logical-error-excel.json", isRecordedCase);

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
  const formulaCell: [string, Written] = [recorded.cell, recorded.formula];
  const placed = [...Object.entries(recorded.setup), formulaCell].map(([address, value]) => ({ ...position(address), value }));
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

function assertAnswer(actual: CellValue, expected: Written, label: string): void {
  if (typeof expected === "number") assertRelativelyClose(actual, expected, label);
  else assert.equal(actual, expected, label);
}

describe("COUNTIF-family criteria naming a logical or an error, against Excel's recorded answers", () => {
  RECORDED_CASES.forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => {
      const actual = answers(recorded);
      expectedRows(recorded.expect).forEach((row, i) => row.forEach((expected, j) => assertAnswer(actual[i]?.[j] ?? "", expected, `${i},${j}`)));
    });
  });
});
