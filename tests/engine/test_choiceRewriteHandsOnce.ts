// A choice the evaluator rewrites before taking it element by element (a sibling read as the reference it answers) keeps
// the operand its decision calculated, and is not decided again: its reader draws and answers as LET does (#985).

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

const DRAWING = [
  "SORT(SEQUENCE(2,1,RAND()))",
  "RANDARRAY(2,1)",
  "SEQUENCE(1,2,RAND())",
  "(RANDARRAY(2,1))",
  "SORT(RAND())",
  "RANDARRAY(1,1)",
  "SEQUENCE(1,1,RAND())",
];
const REWRITTEN = ["INDEX(A1,1)", "INDEX(A1:A3,3)", "TAKE(A1:A3,1)", "OFFSET(A1,2,0)", "XLOOKUP(3,A1:A3,A1:A3)"];
const CHOICES = [
  "IFERROR(«X»,«S»)",
  "IFNA(«X»,«S»)",
  "IF(«X»,«S»,2)",
  "IF(«X»,1,«S»)",
  "CHOOSE(«X»,«S»,6)",
  "IFS(«X»,«S»)",
  "SWITCH(«X»,1,«S»,3)",
  "IF(ISNUMBER(«X»),«S»,A3)",
  "IFERROR( «X» , «S» )",
  "IF(«X»,«S»,«S»)",
];
const READERS = ["SUM(@)", "COUNT(@)", "ROWS(@)", "ISREF(@)", "MAX(@)", "@"];

const written = (choice: string, operand: string, sibling: string): string => choice.replaceAll("«X»", operand).replaceAll("«S»", sibling);

describe("a choice rewritten before it is taken element by element", () => {
  it("draws once and answers as LET, as the issue's sheet shows", () => {
    const cases: readonly (readonly [string, string])[] = [
      ["IFERROR(SORT(SEQUENCE(2,1,RAND())),INDEX(A1,1))", "SUM"],
      ["IFERROR(RANDARRAY(2,1),INDEX(A1,1))", "SUM"],
      ["IF(SORT(SEQUENCE(2,1,RAND())),TAKE(A1:A3,1),2)", "SUM"],
      ["IFERROR(SORT(RAND()),INDEX(A1,1))", "SUM"],
      ["IF(SORT(RAND()),TAKE(A1:A3,1),2)", "SUM"],
    ];
    cases.forEach(([choice, reader]) => {
      const bound = drawn(`=LET(b,${choice},${reader}(b))`);
      assert.equal(bound.draws, 1, choice);
      assert.deepEqual(drawn(`=${reader}(${choice})`), bound, choice);
    });
  });

  it("answers and draws as the same choice bound by LET, whichever sibling is rewritten", () =>
    DRAWING.forEach((operand) =>
      REWRITTEN.forEach((sibling) =>
        CHOICES.forEach((choice) =>
          READERS.forEach((reader) => {
            const choiceText = written(choice, operand, sibling);
            assert.ok(!choiceText.includes("«") && choiceText.startsWith(choice.slice(0, choice.indexOf("("))), choiceText);
            const formula = `=${reader.replace("@", choiceText)}`;
            assert.deepEqual(drawn(formula), drawn(`=LET(b,${choiceText},${reader.replace("@", "b")})`), formula);
          }),
        ),
      ),
    ));

  it("draws as before where another draw stands beside the drawing call in its argument", () => {
    // Pinned at main's counts: a handed value would turn away the hold of the draw beside it, or leave that draw unheld.
    const cases: readonly (readonly [string, number])[] = [
      ["=SUM(IF(SEQUENCE(2)*RAND()<0.8,TAKE(A1:A3,1),2))", 2],
      ["=SINGLE(IF(TRUE,IF(SEQUENCE(2)*RAND()<0.3,A1,A3),0))", 2],
      ["=SUM(IFERROR(SEQUENCE(1)+RANDARRAY(1,A1),TAKE(A1:A3,1)))", 2],
      ["=SUM(IFNA(RANDARRAY(1)+SORT(RAND()),TAKE(A1:A3,1)))", 4],
    ];
    cases.forEach(([formula, draws]) => assert.equal(drawn(formula).draws, draws, formula));
  });

  it("reads a one-cell table again as before unless it is a whole drawing argument beside arguments that draw nothing, its cell formula's only draw", () => {
    // Pinned at main: any other one-cell value handed on turns away the hold of a draw beside it, or is read again by the handler.
    const cases: readonly (readonly [string, number])[] = [
      ["=SUM(IF(SEQUENCE(1),RANDARRAY(1)+0,TAKE(A1:A3,1)))", 1],
      ["=COUNT(IF(TRUE,CHOOSE(RANDARRAY(1)<0.5,A2,A1),0))", 2],
      ["=SUM(IF(SORT(RAND()>0.5),TAKE(A1:A3,1),6),IF(RAND(),A1,A3))", 3],
      ["=SUM(IFERROR(SORT(RAND()),INDEX(A1,1)),IF(RAND(),A1,A3))", 3],
      ["=SUM(IF(SORT(RAND()>0.5),INDEX(A1,1),Missing!A1))", 2],
      ["=SUM(IFERROR(SORT(RANDBETWEEN(1,100)),INDEX(A1,1)),IF(REDUCE(1,{100},RANDBETWEEN),A1,A3))", 3],
      ["=SUM(IFERROR(SORT(RANDBETWEEN(1,100)),INDEX(A1,1)),IF(REDUCE(1,{1},LHS),A1,A3))", 2],
    ];
    cases.forEach(([formula, draws]) => assert.equal(drawn(formula).draws, draws, formula));
  });

  it("reads a table again as before where its choice reads anything before it, which may draw again", () => {
    // Pinned at main: the condition read before the table shifts the draws the kept table was decided by.
    const cases: readonly (readonly [string, number])[] = [["=SUM(IFS(RAND()<0.3,9,SEQUENCE(2,1,RAND()),TAKE(A1:A3,1)))", 5]];
    cases.forEach(([formula, draws]) => assert.equal(drawn(formula).draws, draws, formula));
  });
});

describe("a rewritten choice beside a later drawn decision or a missing sheet", () => {
  it("answers and draws as LET beside a later decision of one drawn value, and beside a missing sheet", () => {
    // The missing sheet's diagnostic is not compared: the formula reports it with no draw and no rewrite as well.
    [
      [
        "=SUM(IF(SORT(SEQUENCE(2,1,RAND())>0.5),TAKE(A1:A3,1),6),IF(RAND(),A1,A3))",
        "=LET(b,IF(SORT(SEQUENCE(2,1,RAND())>0.5),TAKE(A1:A3,1),6),SUM(b,IF(RAND(),A1,A3)))",
      ],
      ["=SUM(IF(SORT(SEQUENCE(2,1,RAND())>0.5),1,6),IF(RAND(),A1,A3))", "=LET(b,IF(SORT(SEQUENCE(2,1,RAND())>0.5),1,6),SUM(b,IF(RAND(),A1,A3)))"],
      [
        "=SUM(IFERROR(SORT(SEQUENCE(2,1,RAND())),INDEX(A1,1)),IF(RAND()>0.5,A1,A3))",
        "=LET(b,IFERROR(SORT(SEQUENCE(2,1,RAND())),INDEX(A1,1)),SUM(b,IF(RAND()>0.5,A1,A3)))",
      ],
      ["=SUM(IF(SORT(SEQUENCE(2,1,RAND())>0.5),INDEX(A1,1),Missing!A1))", "=LET(b,IF(SORT(SEQUENCE(2,1,RAND())>0.5),INDEX(A1,1),Missing!A1),SUM(b))"],
    ].forEach(([formula = "", bound = ""]) => assert.deepEqual(drawn(formula), drawn(bound), formula));
  });
});
