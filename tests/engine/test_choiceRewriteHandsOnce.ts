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

const DRAWING = ["SORT(RAND())", "SORT(SEQUENCE(2,1,RAND()))", "RANDARRAY(2,1)", "RANDARRAY(1,1)"];
const REWRITTEN = ["INDEX(A1,1)", "INDEX(A1:A3,3)", "TAKE(A1:A3,1)", "OFFSET(A1,2,0)", "XLOOKUP(3,A1:A3,A1:A3)"];
const CHOICES = [
  "IFERROR(X,S)",
  "IFNA(X,S)",
  "IF(X,S,2)",
  "IF(X,1,S)",
  "CHOOSE(X,S,6)",
  "IFS(X,S)",
  "SWITCH(X,1,S,3)",
  "IF(ISNUMBER(X),S,A3)",
  "IFERROR( X , S )",
  "IF(X,S,S)",
];
const READERS = ["SUM(@)", "COUNT(@)", "ROWS(@)", "ISREF(@)", "MAX(@)", "@"];

const written = (choice: string, operand: string, sibling: string): string =>
  choice.replaceAll("X", "\u0001").replaceAll("S", sibling).replaceAll("\u0001", operand);

describe("a choice rewritten before it is taken element by element", () => {
  it("draws once and answers as LET, as the issue's sheet shows", () => {
    const cases: readonly (readonly [string, string])[] = [
      ["IFERROR(SORT(SEQUENCE(2,1,RAND())),INDEX(A1,1))", "SUM"],
      ["IFERROR(SORT(RAND()),INDEX(A1,1))", "SUM"],
      ["IF(SORT(SEQUENCE(2,1,RAND())),TAKE(A1:A3,1),2)", "SUM"],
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
            const formula = `=${reader.replace("@", choiceText)}`;
            assert.deepEqual(drawn(formula), drawn(`=LET(b,${choiceText},${reader.replace("@", "b")})`), formula);
          }),
        ),
      ),
    ));
});
