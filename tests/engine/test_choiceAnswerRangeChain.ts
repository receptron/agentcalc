// A range ending at a reference-passing IFERROR, IFNA or LET in a choosing call's answer answers as the range written
// there, for aggregates, SUMIF and COUNTIF, and calls lifted over it (#992); any other such answer reads as on main.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { spilledColumnBeside, valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

// A1 = 1, A2 = 2, A3 = 7: the issue's sheet. The formula is written in A4.
const ROWS: StoredCellValue[][] = [[1], [2], [7]];
// A3 blank: a passed range keeps its blank cell, as the range written there does.
const BLANK_ROWS: StoredCellValue[][] = [[1], [2], [""]];

/** The answer's error code, or the answer itself. */
const shown = (answer: CellValue): CellValue => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

/** Each formula answers as its written form, with the chain written as the range it bounds. */
const expectWritten = (rows: StoredCellValue[][], pairs: readonly (readonly [string, string])[]): void =>
  pairs.forEach(([formula, written]) => assert.deepEqual(shown(valueBelow(rows, formula)), shown(valueBelow(rows, written)), formula));

const expectAnswers = (rows: StoredCellValue[][], cases: readonly (readonly [string, CellValue])[]): void =>
  cases.forEach(([formula, expected]) => assert.deepEqual(shown(valueBelow(rows, formula)), expected, formula));

describe("a chosen range ending at a passing IFERROR, IFNA or LET", () => {
  it("answers the range under an aggregate, as the issue's formulas", () => {
    expectAnswers(ROWS, [
      ["=SUM(IF(TRUE,A1:IFERROR(A3,A3),1))", 10],
      ["=SUM(IF(TRUE,A1:LET(x,A3,x),1))", 10],
      ["=SUMIF(IF(TRUE,A1:IFERROR(A3,A3),1),1)", 1],
    ]);
  });

  it("answers as the written range for each reader and choice", () => {
    expectWritten(ROWS, [
      ["=MAX(IF(TRUE,IFERROR(A3,A3):A1,1))", "=MAX(IF(TRUE,A3:A1,1))"],
      ["=AVERAGE(CHOOSE(1,A1:IFNA(A3,A3),1))", "=AVERAGE(CHOOSE(1,A1:A3,1))"],
      ["=SUM(IFERROR(1/0,A1:IFERROR(A3,A3)))", "=SUM(IFERROR(1/0,A1:A3))"],
      ["=SUM(IF(FALSE,1,(A1:IFERROR(A3,A3))))", "=SUM(IF(FALSE,1,(A1:A3)))"],
      ["=COUNTIF(IF(TRUE,A1:IFNA(A3,A3),1),1)", "=COUNTIF(IF(TRUE,A1:A3,1),1)"],
      ["=COUNT(SWITCH(1,1,A1:LET(x,A3,y,x,y)))", "=COUNT(SWITCH(1,1,A1:A3))"],
      ["=SUM(IF(A1=1,S!A1:IFERROR(S!A3,S!A3),1))", "=SUM(IF(A1=1,S!A1:S!A3,1))"],
      ["=ROWS(IFS(TRUE,A1:IFERROR(A3,A3)))", "=ROWS(IFS(TRUE,A1:A3))"],
    ]);
    expectWritten(BLANK_ROWS, [
      ['=COUNTIF(IF(TRUE,A1:IFERROR(A3,A3),1),"<>")', '=COUNTIF(IF(TRUE,A1:A3,1),"<>")'],
      ["=COUNTA(IF(TRUE,A1:IFNA(A3,A3),1))", "=COUNTA(IF(TRUE,A1:A3,1))"],
    ]);
  });

  it("spills the range through a call lifted over the choice", () => {
    assert.deepEqual(spilledColumnBeside("=ABS(IF(TRUE,A1:IFERROR(A3,A3),1))", ROWS), [1, 2, 7]);
    assert.deepEqual(spilledColumnBeside("=IF(A1=1,IFNA(A3,A3):A1,1)*2", ROWS), [2, 4, 14]);
  });

  it("draws a drawn decision once, as the written range does", () => {
    const counted = (formula: string): { answer: CellValue; draws: number } => withScriptedDraws([0.3], () => valueBelow(ROWS, formula));
    assert.deepEqual(counted("=SUM(IF(RAND()<2,A1:IFERROR(A3,A3),1))"), counted("=SUM(IF(RAND()<2,A1:A3,1))"));
    assert.deepEqual(counted("=SUM(IF(RAND()<2,A1:IFERROR(A3,A3),1))"), { answer: 10, draws: 1 });
  });

  // Each answer is origin/main's for the same formula; this change leaves them.
  it("reads as on main for any other chain, a calculated or drawn catcher included", () => {
    expectAnswers(ROWS, [
      ["=SUM(IF(TRUE,A1:IFERROR(1/0,A3),1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:IFERROR(A3,A3):A2,1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:LET(x,A3,x+0),1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:IFERROR (A3,A3),1))", "#VALUE!"],
      ["=ABS(IF(RAND()<2,A1:IFERROR(A3,A3),1))", "#VALUE!"],
      ["=ABS(IF(TRUE,S!A1:IFERROR(S!A3,S!A3),1))", "#VALUE!"],
    ]);
  });
});
