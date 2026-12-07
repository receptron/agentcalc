// ACCRINT against Excel's recorded answers (tests/engine/fixtures/accrint-excel.json): quasi-coupon
// periods after first_interest, first_interest before issue, calc_method FALSE, a grid before 1900.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine, errorCodeOf, type CellValue } from "../../src/engine/index.ts";
import { assertRelativelyClose } from "./closeness.ts";
import { referenceCases } from "./referenceFixture.ts";

type Written = string | number | boolean;

interface RecordedCase {
  id: string;
  file: string;
  formula: string;
  cell: string;
  setup: Record<string, Written>;
  expect: number | { error: string };
}

const isRecordedCase = (value: unknown): value is RecordedCase =>
  typeof value === "object" && value !== null && "id" in value && "formula" in value && "cell" in value && "setup" in value && "expect" in value;

const RECORDED_CASES = referenceCases("accrint-excel.json", isRecordedCase);

const ADDRESS = /^([A-Z]+)(\d+)$/;
const columnIndex = (letters: string): number => [...letters].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1;
const position = (address: string): { row: number; col: number } => {
  const [, letters = "A", digits = "1"] = ADDRESS.exec(address) ?? [];
  return { row: Number(digits) - 1, col: columnIndex(letters) };
};

/** What the recorded formula answers at its cell beside its setup cells. */
function answer(recorded: RecordedCase): CellValue {
  const placed = [...Object.entries(recorded.setup), [recorded.cell, recorded.formula] as const].map(([address, value]) =>
    Object.assign(position(address), { value }),
  );
  const height = Math.max(...placed.map(({ row }) => row + 1));
  const width = Math.max(...placed.map(({ col }) => col + 1));
  const data = Array.from({ length: height }, () => Array.from({ length: width }, (): { v: Written } => ({ v: "" })));
  placed.forEach(({ row, col, value }) => {
    const cell = data[row]?.[col];
    if (cell) cell.v = value;
  });
  const at = position(recorded.cell);
  return new SpreadsheetEngine().calculateWorkbook([{ name: "Sheet1", data }])[0]?.data[at.row]?.[at.col] ?? "";
}

describe("ACCRINT against Excel's recorded answers", () => {
  RECORDED_CASES.forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => {
      const actual = answer(recorded);
      if (typeof recorded.expect === "number") assertRelativelyClose(actual, recorded.expect, recorded.id);
      else assert.equal(errorCodeOf(actual), recorded.expect.error, recorded.id);
    });
  });
});
