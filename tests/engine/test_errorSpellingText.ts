// Text that spells an error code is text: ISTEXT reads it as text and SUM skips it, so the weighted statistics and
// META.ANALYSIS leave it out as they leave out other text, while a real error value still answers that error.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SPREADSHEET_ERRORS } from "../../src/engine/spreadsheet-errors.ts";
import { valueBelow } from "./formulaAnswers.ts";

const values = [1, 4, 9];
const weights = [2, 3, 5];
const FORMULAS = [
  "=AVERAGE.WEIGHTED(A1:A3,B1:B3)",
  "=MEDIAN.WEIGHTED(A1:A3,B1:B3)",
  "=STDEV.WEIGHTED(A1:A3,B1:B3)",
  "=PERCENTILE.WEIGHTED(A1:A3,B1:B3,0.5)",
  "=META.ANALYSIS(A1:A3,B1:B3)",
];

/** The sheet with `cell` in place of the second value or of the second weight. */
const sheetWith = (cell: string, column: 0 | 1): (string | number)[][] =>
  values.map((value, row) => (row === 1 ? (column === 0 ? [cell, weights[row] ?? 0] : [value, cell]) : [value, weights[row] ?? 0]));

describe("text that spells an error code in a weighted statistic", () => {
  it("is left out as other text is", () => {
    FORMULAS.forEach((formula) =>
      ([0, 1] as const).forEach((column) => {
        const asOtherText = valueBelow(sheetWith("text", column), formula);
        SPREADSHEET_ERRORS.forEach((code) => assert.deepEqual(valueBelow(sheetWith(code, column), formula), asOtherText, `${formula} with ${code}`));
      }),
    );
  });

  it("still answers a real error value's error", () => {
    FORMULAS.forEach((formula) => assert.equal(String(valueBelow(sheetWith("=1/0", 0), formula)), "#DIV/0!", formula));
  });
});
