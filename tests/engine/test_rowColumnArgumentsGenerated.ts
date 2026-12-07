// Generated ROW, COLUMN, ROWS and COLUMNS calls over a value or a reference argument, read directly or through
// ERROR.TYPE, INDEX, ROWS, COLUMNS and SUM (tests/engine/rowColumnArguments.ts), each against the answer Excel's
// rule gives. Rerun with ROW_COLUMN_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateSheet } from "../../src/engine/index.ts";
import { errorCodeOf } from "../../src/engine/spreadsheet-errors.ts";
import { FORMULA_CELL, generatedCase, type RowColumnCase } from "./rowColumnArguments.ts";
import { seededRandom } from "./seededRandom.ts";

const SEED = Number(process.env.ROW_COLUMN_SEED ?? Date.now() % 100000);
const CASE_COUNT = 400;
const SHEET_ROWS = 20;
const SHEET_COLUMNS = 14;
const ADDRESS = /^([A-Z]+)(\d+)$/;

const position = (address: string): { row: number; col: number } => {
  const [, letters = "A", digits = "1"] = ADDRESS.exec(address) ?? [];
  return { row: Number(digits) - 1, col: [...letters].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1 };
};

/** The case's answers from its formula's cell on, an error read as its code. */
function answers(generated: RowColumnCase): unknown[][] {
  const data = Array.from({ length: SHEET_ROWS }, () => Array.from({ length: SHEET_COLUMNS }, (): { v: string | number | boolean } => ({ v: "" })));
  Object.entries(generated.setup).forEach(([address, value]) => {
    const { row, col } = position(address);
    const cell = data[row]?.[col];
    if (cell) cell.v = value;
  });
  const formulaCell = data[FORMULA_CELL.row]?.[FORMULA_CELL.col];
  if (formulaCell) formulaCell.v = generated.formula;
  const calculated = calculateSheet({ name: "Sheet1", data }, undefined, { skipFormatting: true }).data;
  const read = (value: unknown): unknown => errorCodeOf(value) ?? value;
  return generated.expected.map((row, r) => row.map((_, c) => read(calculated[FORMULA_CELL.row + r]?.[FORMULA_CELL.col + c])));
}

describe(`ROW, COLUMN, ROWS and COLUMNS over generated arguments (ROW_COLUMN_SEED=${SEED})`, () => {
  it("answer what Excel's rule gives for a value or a reference", () => {
    const random = seededRandom(SEED);
    Array.from({ length: CASE_COUNT }, () => generatedCase(random)).forEach((generated) => {
      assert.deepEqual(answers(generated), generated.expected, `${generated.formula} ${JSON.stringify(generated.setup)} (ROW_COLUMN_SEED=${SEED})`);
    });
  });
});
