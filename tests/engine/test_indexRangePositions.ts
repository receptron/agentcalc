// A reference reader of an INDEX whose row or column is a range of several cells answers what the same positions
// written as an array answer (#641): INDEX lifts over either, so it answers values element by element.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { valueBelow } from "./formulaAnswers.ts";

// A1:A4 = 1 to 4, B1:B2 = 1 and 2; the formula is written in A5.
const ROWS: StoredCellValue[][] = [[1, 1], [2, 2], [3], [4]];

const shown = (answer: CellValue): CellValue => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

/** The formula's answer with its positions written as `B1:B2`, and with them written as `array`. */
const bothWays = (formula: string, array: string): [CellValue, CellValue] => [
  shown(valueBelow(ROWS, formula)),
  shown(valueBelow(ROWS, formula.replaceAll("B1:B2", array))),
];

describe("an INDEX whose positions are a range of several cells", () => {
  it("answers a size or area count as the array of positions does (the issue's rows first)", () => {
    [
      ["=ROWS(INDEX(A1:A4,B1:B2))", 2],
      ["=ROWS(INDEX((A1:A2,A3:A4),B1:B2,1,2))", 2],
      ["=AREAS(INDEX((A1:A2,A3:A4),B1:B2,1,2))", 1],
      ["=ROWS(LET(p,B1:B2,INDEX(A1:A4,p)))", 2],
      ["=ROWS(INDEX(A1:B4,B1:B2,0))", 2],
      ["=COLUMNS(INDEX(A1:B4,1,B1:B2))", 1],
    ].forEach(([formula, expected]) => assert.deepEqual(bothWays(String(formula), "{1;2}"), [expected, expected], String(formula)));
  });

  it("answers the same error or value as the array of positions where nothing reads a size", () => {
    [
      ["=SUM(INDEX(A1:A4,B1:B2))", 3],
      ["=ISREF(INDEX(A1:A4,B1:B2))", false],
      ["=ROWS(INDEX(A1:A4,B1:B2,1,0))", "#VALUE!"],
      ["=ROWS(INDEX(A1:A4,B1:B2,1,5))", "#REF!"],
      ["=ROW(INDEX(A1:A4,B1:B2))", "#VALUE!"],
      ["=SUM(A1:INDEX(A1:A4,B1:B2))", "#VALUE!"],
    ].forEach(([formula, expected]) => assert.deepEqual(bothWays(String(formula), "{1;2}"), [expected, expected], String(formula)));
  });

  it("reads a range of one cell as its one position, a reference", () => {
    [
      ["=ROWS(INDEX(A1:A4,B1:B1))", 1],
      ["=ISREF(INDEX(A1:A4,B2:B2))", true],
      ["=SUM(A1:INDEX(A1:A4,B2:B2))", 3],
    ].forEach(([formula, expected]) => assert.equal(shown(valueBelow(ROWS, String(formula))), expected, String(formula)));
  });
});
