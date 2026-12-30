// A reader of a choice whose decision calculated a call answering a one-cell table, lifted over nothing, reads that call
// as its decision did, as the same choice bound by LET does (#896); decidingOperands.ts hands the value on.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

// A1 = 1, A2 blank, A3 = 3: the formula is written in A4.
const ROWS: StoredCellValue[][] = [[1], [""], [3]];
const SCRIPT = [0.4, 0.7, 0.2, 0.9];

const shown = (answer: CellValue): CellValue => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

const drawn = (formula: string): { answer: CellValue; draws: number } => {
  const { answer, draws } = withScriptedDraws(SCRIPT, () => valueBelow(ROWS, formula));
  return { answer: shown(answer), draws };
};

const DRAWING = ["SORT(RAND())", "SEQUENCE(1,1,RAND())", "UNIQUE(RAND())", "TOCOL(RAND())", "SORT(RANDBETWEEN(1,9))", "SORT(RAND()*2)", "RANDARRAY(1,1)"];
const STEADY = ["SORT(ABS(-2))", "SEQUENCE(ABS(1))", "TRANSPOSE(SUM(1,2))", "SORT(NA())", "SEQUENCE(1,1,1/0)", "SORT(CHOOSE(1,0.5))", "SORT(IF(TRUE,2))"];
const CHOICES = ["IFERROR(X,4)", "IFNA(X,4)", "IF(X,1,2)", "CHOOSE(X,5,6)", "IFS(X,1)", "SWITCH(X,1,2,3)", "IFERROR(X,A1)", "IF(ISNUMBER(X),A1,A3)"];
const READERS = ["SUM(@)", "COUNT(@)", "ROWS(@)", "COLUMNS(@)", "ISREF(@)", "MAX(@)", "COUNTA(@)", "AND(@)", "AVERAGE(@,1)", "SUMPRODUCT(@)", "N(@)", "@"];

/** Each reader over each choice over each operand, with the same choice bound by LET and read through its name. */
function eachRead(operands: readonly string[], check: (formula: string, bound: string) => void): void {
  operands.forEach((operand) =>
    CHOICES.forEach((choice) =>
      READERS.forEach((reader) => {
        const written = choice.replaceAll("X", operand);
        check(`=${reader.replace("@", written)}`, `=LET(b,${written},${reader.replace("@", "b")})`);
      }),
    ),
  );
}

// A drawing sibling the choice's lift holds once (liftDrawHold.ts); a handed value would turn that hold away.
const SIBLING_HOLDS: readonly (readonly [string, CellValue, number])[] = [
  ["=SUM(IF(SORT(IF(FALSE,RAND(),1)),SORT(RANDBETWEEN(1,9))+0,0))", 8, 1],
  ["=SUM(IF(SORT(RAND()),SORT(RANDBETWEEN(1,9))+0,0))", 8, 3],
  ["=SUM(IFS(SORT(IF(FALSE,RAND(),1)),SORT(RANDBETWEEN(1,9))+0))", 8, 1],
  ["=SUM(IFS(SORT(RAND()),SORT(RANDBETWEEN(1,9))+0))", 8, 3],
  ["=SUM(CHOOSE(SORT(IF(FALSE,RAND(),1)),SORT(RANDBETWEEN(1,9))+0,0))", 8, 1],
  ["=SUM(CHOOSE(SORT(RAND()),SORT(RANDBETWEEN(1,9))+0,0))", "#VALUE!", 3],
  ["=SUM(SWITCH(SORT(IF(FALSE,RAND(),1)),1,SORT(RANDBETWEEN(1,9))+0,0))", 8, 1],
  ["=SUM(SWITCH(SORT(RAND()),1,SORT(RANDBETWEEN(1,9))+0,0))", 0, 3],
];

describe("a reader of a choice deciding on a call answering a one-cell table", () => {
  it("draws it once, as the issue's sheet shows", () => {
    const cases: readonly (readonly [string, CellValue])[] = [
      ["=COUNT(IFERROR(SORT(RAND()),4))", 1],
      ["=SUM(IFERROR(SORT(RAND()),4))", 0.4],
      ["=COUNT(IF(SORT(RAND()),1,2))", 1],
    ];
    cases.forEach(([formula, answer]) => assert.deepEqual(drawn(formula), { answer, draws: 1 }, formula));
  });

  it("answers and draws as the same choice bound by LET, for a drawing call", () =>
    eachRead(DRAWING, (formula, bound) => assert.deepEqual(drawn(formula), drawn(bound), formula)));

  it("answers as the same choice bound by LET, for a call that draws nothing", () =>
    eachRead(STEADY, (formula, bound) => assert.deepEqual(drawn(formula), drawn(bound), formula)));

  it("reads again a call written with a reference, a name, text, a space, a union, a chart or a call that may answer a table", () => {
    const cases: readonly (readonly [string, CellValue, number])[] = [
      ["=SUM(IFERROR(SORT(RAND()+A1),4))", 1.7, 2],
      ['=SUM(IFERROR(SORT(RAND()&""),4))', 0, 2],
      ["=SUM(IFERROR(SORT(RAND() *2),4))", 1.4, 2],
      ["=SUM(IFERROR(SORT(SORT(RAND())),4))", 0.7, 2],
      ["=SUM(IFERROR(SORT((RAND(),RAND())),4))", 0, 4],
      ["=SUM(IFERROR(SORT(SPARKLINE(RAND())),4))", 0, 3],
    ];
    cases.forEach(([formula, answer, draws]) => assert.deepEqual(drawn(formula), { answer, draws }, formula));
  });

  it("reads again a call its choice reads after something else, which the decision may skip or take out of order", () => {
    const cases: readonly (readonly [string, CellValue, number])[] = [
      ["=SUM(IFS(RAND()>0.5,1,SORT(RAND()),2))", 1, 4],
      ["=SUM(SWITCH(1,RAND(),0,SORT(ROUND(RAND(),0)),1,2))", 2, 4],
      ["=ROWS(IFS(FALSE,SORT(RAND()),SEQUENCE(1+(ABS(RAND()-0.4)>0.1)),1))", 2, 3],
    ];
    cases.forEach(([formula, answer, draws]) => assert.deepEqual(drawn(formula), { answer, draws }, formula));
  });

  it("reads again a call its choice's own reading would read again, inside a larger argument or beside a sibling handing a callback or drawing, and a call that draws nothing", () => {
    const cases: readonly (readonly [string, CellValue, number])[] = [
      ["=SUM(IF(SEQUENCE(1+(RAND()>0.5)),1,LET(z,2,z)))", 2, 2],
      ["=SUM(IFERROR(SORT(RAND()),LET(z,1,z)))", 0.2, 3],
      ["=ROWS(IF(SEQUENCE(1+(RAND()>0.5))>0.5,1,2))", 2, 2],
      ["=SUM(IF(SORT(RAND())+RAND()>1,1,2))", 2, 5],
      ["=SUM(IFERROR(SORT(ABS(-2))+SORT(RANDBETWEEN(1,9)),4))", 4, 2],
      ["=SUM(IFNA(SORT(ABS(-2))+SORT(RANDBETWEEN(1,9)),4))", 4, 2],
      ...SIBLING_HOLDS,
    ];
    cases.forEach(([formula, answer, draws]) => assert.deepEqual(drawn(formula), { answer, draws }, formula));
  });

  it("leaves a choice ending a range, and a reference reader over a catcher holding the call in a larger argument, as before", () => {
    assert.deepEqual(drawn("=SUM(IF(SORT(RAND()),1,2):A3)"), { answer: "#VALUE!", draws: 4 });
    assert.deepEqual(drawn("=ROWS(IFERROR(SORT(RAND())/0,4))"), { answer: 1, draws: 3 });
  });
});
