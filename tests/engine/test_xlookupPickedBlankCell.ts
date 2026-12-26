// XLOOKUP under an aggregate searches the empty cell a call answers as its lookup array (`IFNA(A4,0)` with A4 empty),
// as the call alone does, where it searched the call's value (#667).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { valueBelow } from "./formulaAnswers.ts";

// A1:A3 = 1, 2, 3 with B1:B3 = 10, 20, 30; A4 empty beside B4 = 40. The formula is written in A5.
const ROWS: StoredCellValue[][] = [
  [1, 10],
  [2, 20],
  [3, 30],
  ["", 40],
];

const shown = (answer: CellValue): CellValue => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

/** The call alone and under SUM, each as answered in A5. */
const aloneAndSummed = (call: string): [CellValue, CellValue] => [shown(valueBelow(ROWS, `=${call}`)), shown(valueBelow(ROWS, `=SUM(${call})`))];

// Calls answering the empty cell A4: a blank sorts after every value, so match mode 1 finds it and -1 does not.
const BLANK_ANSWERING = [
  "IFNA(A4,0)",
  "IFERROR(A4,0)",
  "IFERROR(A4,A1)",
  "IFNA((A4),0)",
  "IFNA(C9,0)",
  "IFNA(IF(TRUE,A4),0)",
  "IFNA(OFFSET(A1,3,0),0)",
  "IFERROR(INDEX(A1:A4,4),0)",
  "LET(x,A4,x)",
  "IF(A1=1,A4)",
  "IFS(TRUE,A4)",
  "SWITCH(1,1,A4)",
];

describe("XLOOKUP's picker under an aggregate", () => {
  it("searches the empty cell a call answers, as the call alone does (the issue's row first)", () => {
    BLANK_ANSWERING.forEach((array) => {
      assert.deepEqual(aloneAndSummed(`XLOOKUP(1,${array},B4,99,1)`), [40, 40], array);
      assert.deepEqual(aloneAndSummed(`XLOOKUP(1,${array},B4,99,-1)`), [99, 99], array);
    });
  });

  it("answers alike alone and summed where the call answers a filled cell, a range or a missing sheet", () => {
    [
      ["XLOOKUP(2,IF(TRUE,A1:A3),B1:B3,99)", 20],
      ["XLOOKUP(3,CHOOSE(1,A1:A3),B1:B3,99)", 30],
      ["XLOOKUP(1,IFNA(Sheet9!A4,0),B4,99,1)", "#REF!"],
      ["XLOOKUP(1,IFNA(A1:A4,0),B4,99,1)", "#VALUE!"],
    ].forEach(([call, expected]) => assert.deepEqual(aloneAndSummed(String(call)), [expected, expected], String(call)));
  });
});
