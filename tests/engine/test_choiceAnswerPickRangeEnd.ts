// A range ending at a pick or a plain INDEX, OFFSET or INDIRECT in a choosing call's answer answers as the range
// written there, for the aggregates reading it (#994); SUMIF, a call lifted over it, and any other form, as on main.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

// A1 = 1, A2 = 2, A3 = 7: the issue's sheet. The formula is written in A4.
const ROWS: StoredCellValue[][] = [[1], [2], [7]];
// B1:B3 beside it, so a two-column INDEX or OFFSET has cells to pick.
const WIDE_ROWS: StoredCellValue[][] = [
  [1, 4],
  [2, 5],
  [7, 6],
];
// A2 holds an error: a pick deciding by it resolves to no cell.
const ERROR_ROWS: StoredCellValue[][] = [[1], ["=1/0"], [7]];

/** The answer's error code, or the answer itself. */
const shown = (answer: CellValue): CellValue => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

const expectAnswers = (rows: StoredCellValue[][], cases: readonly (readonly [string, CellValue])[]): void =>
  cases.forEach(([formula, expected]) => assert.deepEqual(shown(valueBelow(rows, formula)), expected, formula));

/** Each formula answers as its written form, with the end written as the cell it passes. */
const expectWritten = (rows: StoredCellValue[][], pairs: readonly (readonly [string, string])[]): void =>
  pairs.forEach(([formula, written]) => assert.deepEqual(shown(valueBelow(rows, formula)), shown(valueBelow(rows, written)), formula));

describe("a chosen range ending at a pick or a plain reference call", () => {
  it("answers the range under an aggregate, as the issue's formulas", () => {
    expectAnswers(ROWS, [
      ["=SUM(IF(TRUE,A1:IF(TRUE,A3),1))", 10],
      ["=SUM(IF(TRUE,A1:CHOOSE(1,A3),1))", 10],
      ["=SUM(IF(TRUE,A1:INDEX(A1:A3,3),1))", 10],
      ["=SUM(IF(TRUE,A1:OFFSET(A1,2,0),1))", 10],
    ]);
  });

  it("answers as the written range for each pick, reader and choice", () => {
    expectWritten(ROWS, [
      ["=MAX(IF(TRUE,IF(TRUE,A3):A1,1))", "=MAX(IF(TRUE,A3:A1,1))"],
      ["=MIN(CHOOSE(1,A1:IFS(TRUE,A2),1))", "=MIN(CHOOSE(1,A1:A2,1))"],
      ["=AVERAGE(SWITCH(1,1,A1:SWITCH(2,1,A2,A3)))", "=AVERAGE(SWITCH(1,1,A1:A3))"],
      ["=COUNT(IFS(TRUE,A1:IF(FALSE,A3,A2)))", "=COUNT(IFS(TRUE,A1:A2))"],
      ["=AND(IFERROR(1/0,A1:CHOOSE(2,A1,A3)))", "=AND(IFERROR(1/0,A1:A3))"],
      ["=OR(IF(FALSE,1,A1:IF(A1,IF(FALSE,A1,A3))))", "=OR(IF(FALSE,1,A1:A3))"],
      ["=XOR(IF(TRUE,A1:IFNA(A3,0),1))", "=XOR(IF(TRUE,A1:A3,1))"],
      ["=XOR(IF(TRUE,A1:IFERROR(A3,0),1))", "=XOR(IF(TRUE,A1:A3,1))"],
      ["=SUM(IF(TRUE,A1:IF(TRUE,A3,IF(A4,A1,A4)),1))", "=SUM(IF(TRUE,A1:A3,1))"],
      ["=SUM(IF(TRUE,a1:if(true,a3),1))", "=SUM(IF(TRUE,A1:A3,1))"],
      ["=SUM(IF(TRUE,(A1:IF(TRUE,A3)),1))", "=SUM(IF(TRUE,(A1:A3),1))"],
    ]);
  });

  it("answers as the written range for each plain INDEX, OFFSET and INDIRECT", () => {
    expectWritten(WIDE_ROWS, [
      ["=SUM(IF(TRUE,A1:INDEX(A1:B3,3,2),1))", "=SUM(IF(TRUE,A1:B3,1))"],
      ["=SUM(CHOOSE(1,INDEX(A1:A3,2):B1,1))", "=SUM(CHOOSE(1,A2:B1,1))"],
      ["=AVERAGE(IF(TRUE,A1:OFFSET(A1,1,1),1))", "=AVERAGE(IF(TRUE,A1:B2,1))"],
      ['=MAX(IF(TRUE,A1:INDIRECT("B2"),1))', "=MAX(IF(TRUE,A1:B2,1))"],
    ]);
  });

  // The formula stands in A4: an end at A4 is its own cell, as the range written at the top level reads it.
  it("reads the formula's own cell as the range written at the top level does", () => {
    [
      ["=SUM(IF(TRUE,A1:IF(TRUE,A4),1))", "=SUM(A1:IF(TRUE,A4))"],
      ["=SUM(IF(TRUE,A1:IF(A4,A3),1))", "=SUM(A1:IF(A4,A3))"],
      ["=SUM(IF(TRUE,A1:INDEX(A1:A4,4),1))", "=SUM(A1:INDEX(A1:A4,4))"],
      ['=SUM(IF(TRUE,A1:INDIRECT("A4"),1))', '=SUM(A1:INDIRECT("A4"))'],
    ].forEach(([formula = "", topLevel = ""]) => assert.deepEqual(shown(valueBelow(ROWS, formula)), shown(valueBelow(ROWS, topLevel)), formula));
  });
});

// Each answer is origin/main's for the same formula; this change leaves them.
describe("a chosen range ending at a pick or a reference call left as on main", () => {
  it("reads SUMIF, COUNTIF, COUNTA and a call lifted over the choice as on main", () => {
    expectAnswers(ROWS, [
      ["=SUMIF(IF(TRUE,A1:IF(TRUE,A3),1),1)", 0],
      ["=COUNTIF(IF(TRUE,A1:IF(TRUE,A3),1),1)", 0],
      ["=COUNTA(IF(TRUE,A1:CHOOSE(1,A3),1))", 1],
      ["=ABS(IF(TRUE,A1:IF(TRUE,A3),1))", "#VALUE!"],
    ]);
  });

  it("reads a pick deciding by anything but cells, logicals and whole numbers, and a calculated reference call, as on main", () => {
    expectAnswers(ROWS, [
      ["=SUM(IF(TRUE,A1:IF(A1=1,A3),1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:IF(TRUE,(A3)),1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:IF(TRUE,S!A3),1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:CHOOSE(1.5,A3),1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:IF (TRUE,A3),1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:INDEX(A1:A3,1+2),1))", "#VALUE!"],
      ['=SUM(IF(TRUE,A1:INDIRECT("A"&3),1))', "#VALUE!"],
      ["=SUM(IF(TRUE,A1:IF(TRUE,A$3),1))", "#VALUE!"],
    ]);
  });

  // The evaluator hands the chosen answer on rewritten; only a chain the cell's formula writes so is read as the range.
  it("reads an end the evaluator rewrote before reading it as on main", () => {
    expectAnswers(ROWS, [
      ["=SUM(IF(TRUE,A1:IF(TRUE,+A3),1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:IF(TRUE,@A3),1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:INDEX(+A3,1),1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:OFFSET(+A1,2,0),1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:INDEX(A1:A3,+3),1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:OFFSET(A1,+2,0),1))", "#VALUE!"],
      ['=SUM(IF(TRUE,A1:INDIRECT(+"A3"),1))', "#VALUE!"],
      ["=SUM(LET(XFE1,A3,IF(TRUE,A1:IF(TRUE,XFE1),1)))", "#VALUE!"],
      ['=SUM(LET(x,"A"&3,IF(TRUE,A1:INDIRECT(x),1)))', "#VALUE!"],
      ['=SUM(IF(TRUE,A1:IF(TRUE,+A3),"Comment (A1:IF(TRUE,A3))"))', "#VALUE!"],
      ["=SUM(IF(TRUE,+IF(TRUE,A3):A1,1))", "#VALUE!"],
      ["=SUM(IF(TRUE,+A1:IF(TRUE,A3),1))", "#VALUE!"],
      ["=SUM(IF(TRUE,+(A1:IF(TRUE,A3)),1))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:(IF(TRUE,+A3)),A1:IF(TRUE,A3)))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:(INDEX(+A3,1)),A1:INDEX(A3,1)))", "#VALUE!"],
      ["=SUM(IF(TRUE,A1:(OFFSET(+A1,2,0)),A1:OFFSET(A1,2,0)))", "#VALUE!"],
    ]);
  });

  it("answers the error of a cell a pick decides by, as on main", () => {
    expectAnswers(ERROR_ROWS, [["=SUM(IF(TRUE,A1:IF(A2,A3),1))", "#DIV/0!"]]);
  });

  // The resolved chain is no one reference, so the area an OFFSET of a written height names reads as on main.
  it("reads an end naming an area as on main", () => {
    expectAnswers(WIDE_ROWS, [["=SUM(IF(TRUE,A1:OFFSET(B1,1,0,2,1),1))", "#VALUE!"]]);
  });

  // A draw anywhere in the cell's formula lifts the calls around it and decides each choice again.
  it("reads a chain in a formula that draws as on main, with main's draws", () => {
    const counted = (formula: string): { answer: CellValue; draws: number } => withScriptedDraws([0.2, 0.8], () => shown(valueBelow(ROWS, formula)));
    assert.deepEqual(counted("=SUM(IF(TRUE,A1:IF(TRUE,A3),1),RAND()*0)"), { answer: "#VALUE!", draws: 1 });
    assert.deepEqual(counted("=SUM(IF(RAND()<2,A1:CHOOSE(1,A3),1))"), { answer: "#VALUE!", draws: 1 });
  });
});
