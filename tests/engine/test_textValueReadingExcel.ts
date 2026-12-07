// Text read as a number, a date or a time, in VALUE, DATEVALUE, TIMEVALUE, NUMBERVALUE, arithmetic and
// criteria, against Excel's recorded answers (tests/engine/fixtures/text-value-reading-excel.json):
// each recorded formula at its cell beside its setup cells.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SpreadsheetEngine, errorCodeOf, type CellValue } from "../../src/engine/index.ts";
import { RELATIVE_TOLERANCE } from "./closeness.ts";

type RecordedValue = string | number | boolean | null | { error: string };

interface RecordedCase {
  id: string;
  file: string;
  formula: string;
  cell: string;
  setup: Record<string, string | number | boolean>;
  expect: RecordedValue | RecordedValue[];
}

const isRecordedCase = (value: unknown): value is RecordedCase =>
  typeof value === "object" && value !== null && "id" in value && "formula" in value && "cell" in value && "setup" in value && "expect" in value;

const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/text-value-reading-excel.json", import.meta.url), "utf8"));
const RECORDED_CASES: RecordedCase[] =
  typeof parsed === "object" && parsed !== null && "cases" in parsed && Array.isArray(parsed.cases) ? parsed.cases.filter(isRecordedCase) : [];

const ADDRESS = /^([A-Z]+)(\d+)$/;
const columnIndex = (letters: string): number => [...letters].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1;
const position = (address: string): { row: number; col: number } => {
  const [, letters = "A", digits = "1"] = ADDRESS.exec(address) ?? [];
  return { row: Number(digits) - 1, col: columnIndex(letters) };
};

const expectedCells = (expect: RecordedCase["expect"]): RecordedValue[] => (Array.isArray(expect) ? expect : [expect]);

/** The recorded formula's answers at its cell and the cells its spill covers, in row order. */
function answers(recorded: RecordedCase): CellValue[] {
  const expected = expectedCells(recorded.expect);
  const at = position(recorded.cell);
  const cells: [string, string | number | boolean][] = [...Object.entries(recorded.setup), [recorded.cell, recorded.formula]];
  const placed = cells.map(([address, value]) => Object.assign(position(address), { value }));
  const height = Math.max(at.row + expected.length, ...placed.map(({ row }) => row + 1));
  const width = Math.max(at.col + expected.length, ...placed.map(({ col }) => col + 1));
  const data = Array.from({ length: height }, () => Array.from({ length: width }, (): { v: string | number | boolean } => ({ v: "" })));
  placed.forEach(({ row, col, value }) => {
    const cell = data[row]?.[col];
    if (cell) cell.v = value;
  });
  const calculated = new SpreadsheetEngine().calculateWorkbook([{ name: "Sheet1", data }])[0]?.data ?? [];
  return expected.map((_, index) => calculated[at.row]?.[at.col + index] ?? "");
}

/** Whether an answer is the recorded one: a number within the tests' relative tolerance, a blank as "" or 0. */
function sameAnswer(actual: CellValue, expected: RecordedValue): boolean {
  if (expected === null) return actual === "" || actual === 0;
  if (typeof expected === "object") return errorCodeOf(actual) === expected.error;
  if (typeof expected === "number" && typeof actual === "number") return Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.max(Math.abs(expected), 1);
  return actual === expected;
}

describe("text read as a value against Excel's recorded answers", () => {
  it("has the recorded cases", () => assert.ok(RECORDED_CASES.length > 0));

  RECORDED_CASES.forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => {
      const actual = answers(recorded);
      const expected = expectedCells(recorded.expect);
      assert.ok(
        expected.every((value, index) => sameAnswer(actual[index] ?? "", value)),
        `${JSON.stringify(actual)} vs ${JSON.stringify(recorded.expect)}`,
      );
    });
  });
});
