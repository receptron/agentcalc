// A range ending at a reference-passing IFERROR, IFNA or LET in a choosing call's answer answers as the range written
// there, for aggregates, SUMIF and COUNTIF (#992); a call lifted over it, and any other such answer, reads as on main.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

// A1 = 1, A2 = 2, A3 = 7: the issue's sheet. The formula is written in A4.
const ROWS: StoredCellValue[][] = [[1], [2], [7]];
// A2 blank: a passed range keeps its blank cell, as the range written there does.
const BLANK_ROWS: StoredCellValue[][] = [[1], [""], [7]];
// A3 holds an error: a catcher passing A3 passes nothing (#841), one falling back to A2 passes A2.
const ERROR_ROWS: StoredCellValue[][] = [[1], [2], ["=1/0"]];
const NA_ROWS: StoredCellValue[][] = [[1], [2], ["=NA()"]];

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

  // #613: the written range under a choice that writes a drawing call loses its blank at COUNTIF; the chain keeps it, as A1:A3 alone does.
  it("keeps the blank where the choice writes a drawing call left untaken", () => {
    expectWritten(BLANK_ROWS, [['=COUNTIF(IF(TRUE,A1:IFERROR(A3,A3),RAND()),"")', '=COUNTIF(A1:A3,"")']]);
  });

  it("draws a drawn decision once, as the written range does", () => {
    const counted = (formula: string): { answer: CellValue; draws: number } => withScriptedDraws([0.3], () => valueBelow(ROWS, formula));
    assert.deepEqual(counted("=SUM(IF(RAND()<2,A1:IFERROR(A3,A3),1))"), counted("=SUM(IF(RAND()<2,A1:A3,1))"));
    assert.deepEqual(counted("=SUM(IF(RAND()<2,A1:IFERROR(A3,A3),1))"), { answer: 10, draws: 1 });
  });

  // Each answer is origin/main's for the same formula; this change leaves them.
  it("reads as on main for any other chain, a calculated catcher and a call lifted over the choice included", () => {
    expectAnswers(ROWS, [
      ["=SUM(IF(TRUE,A1:IFERROR(1/0,A3),1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:IFERROR(A3,A3):A2,1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:LET(x,A3,x+0),1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:IFERROR (A3,A3),1))", "#VALUE!"],
      ["=ABS(IF(TRUE,A1:IFERROR(A3,A3),1))", "#VALUE!"],
      ["=IF(A1=1,IFNA(A3,A3):A1,1)*2", "#VALUE!"],
    ]);
  });
});

describe("a chosen range chain left as on main", () => {
  // The formula stands in A4: an end at A4 is its own cell, read only if the fallback is needed.
  it("reads no end ahead in a place its function reads only when needed", () => {
    expectAnswers(ROWS, [
      ["=XLOOKUP(1,A1:A3,A1:A3,IF(TRUE,A1:IFERROR(A4,A4),1))", 1],
      ["=XLOOKUP(1,A1:A3,A1:A3,IF(TRUE,A1:IFNA(A4,A4),1))", 1],
      ["=XLOOKUP(1,A1:A3,A1:A3,IF(TRUE,A1:LET(x,A4,x),1))", 1],
      ["=SUM(FILTER(A1:A3,A1:A3>0,IF(TRUE,A1:IFERROR(A4,A4),1)))", 10],
      ["=ISOMITTED(IF(TRUE,A1:LET(x,A4,x),1))", false],
      ["=XLOOKUP(1,A1:A3,A1:A3,IF(A4>0,A1:IFERROR(A3,A3),1))", 1],
      ["=XLOOKUP(1,A1:A3,A1:A3,IF(TRUE,A1:IFERROR(A4,A4),INDEX(A1:A3,1)))", 1],
      ["=XLOOKUP(1,A1:A3,A1:A3,IF(TRUE,A1:IFERROR(A4,A4),B1:B2))", 1],
    ]);
    expectWritten(ROWS, [["=SUM(XLOOKUP(9,A1:A3,A1:A3,IF(TRUE,A1:IFERROR(A3,A3),1)))", "=SUM(XLOOKUP(9,A1:A3,A1:A3,IF(TRUE,A1:A3,1)))"]]);
  });

  it("leaves a catcher passing a cell that holds an error passing nothing, its sibling draw untaken, as on main", () => {
    const counted = (formula: string): { answer: CellValue; draws: number } => withScriptedDraws([0.2, 0.8], () => shown(valueBelow(ERROR_ROWS, formula)));
    assert.deepEqual(counted("=IFERROR(IF(TRUE,A1:IFERROR(A3,A3),1)+RAND(),RAND())"), { answer: 0.2, draws: 1 });
    assert.deepEqual(counted("=IFERROR(IF(TRUE,A1:IFNA(A3,A3),1)+RAND(),RAND())"), { answer: 0.2, draws: 1 });
  });

  it("passes the fallback of a catcher whose first cell holds an error, as the range written there", () => {
    expectWritten(NA_ROWS, [
      ["=SUM(IF(TRUE,A1:IFERROR(A3,A2),1))", "=SUM(IF(TRUE,A1:A2,1))"],
      ["=SUM(IF(TRUE,A1:IFNA(A3,A2),1))", "=SUM(IF(TRUE,A1:A2,1))"],
    ]);
  });
});
