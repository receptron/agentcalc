// A choice decided by a draw, read whole by ISBLANK and its siblings, is decided once: a blank cell it picks stays
// blank and a drawing answer it picks is drawn once, as LET binding the decider gives.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { committedChoice, type ChoiceReading } from "../../src/engine/committedChoice.ts";
import { NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { FormulaValue } from "../../src/engine/types.ts";
import "../../src/engine/index.ts";

/** RAND's answers in turn: a first draw of 0.3 decides `RAND()<0.5` TRUE, a second of 0.8 FALSE. */
const SCRIPT = [0.3, 0.8, 0.6, 0.1, 0.9];

/** What `formula` (no `=`) answers with RAND scripted, and the draws it takes. */
const measured = (formula: string): [unknown, number] => {
  const run = withScriptedDraws(SCRIPT, () => answer(`=${formula}`));
  return [run.answer, run.draws];
};

describe("a choice decided by a draw, read by a function inspecting one value", () => {
  it("keeps the blank cell it picks, from one draw, as LET binding the decider", () => {
    [
      ["ISBLANK(IF(RANDBETWEEN(1,1),A11,RAND()))", "LET(d,RANDBETWEEN(1,1),ISBLANK(IF(d,A11,RAND())))", true],
      ["ISBLANK(CHOOSE(RANDBETWEEN(1,1),A11,RAND()))", "LET(d,RANDBETWEEN(1,1),ISBLANK(CHOOSE(d,A11,RAND())))", true],
      ["ISBLANK(IFS(RANDBETWEEN(1,1),A11,TRUE,RAND()))", "LET(d,RANDBETWEEN(1,1),ISBLANK(IFS(d,A11,TRUE,RAND())))", true],
      ["ISBLANK(SWITCH(RANDBETWEEN(1,1),1,A11,RAND()))", "LET(d,RANDBETWEEN(1,1),ISBLANK(SWITCH(d,1,A11,RAND())))", true],
      ["ISBLANK(IF(RAND()<0.5,A11,RAND()+1))", "LET(d,RAND()<0.5,ISBLANK(IF(d,A11,RAND()+1)))", true],
      ["ISNUMBER(IF(RAND()<0.5,A12,RAND()))", "LET(d,RAND()<0.5,ISNUMBER(IF(d,A12,RAND())))", false],
      ["TYPE(IF(RAND()<0.5,$A$11,RAND()))", "LET(d,RAND()<0.5,TYPE(IF(d,$A$11,RAND())))", 1],
      ["ISBLANK(IF(RAND()<0.5,Sheet2!B5,RAND()))", "LET(d,RAND()<0.5,ISBLANK(IF(d,Sheet2!B5,RAND())))", true],
    ].forEach(([inline, bound, expected]) => {
      assert.deepEqual(measured(String(inline)), [expected, 1], String(inline));
      assert.deepEqual(measured(String(inline)), measured(String(bound)), String(inline));
    });
  });

  it("draws the answer it picks once, and reads a cell it picks as written", () => {
    [
      ["ISBLANK(IF(RAND()>0.5,A11,RAND()))", false, 2],
      ["ISNUMBER(IF(RAND()>0.5,A11,RAND()))", true, 2],
      ["ISBLANK(IF(RAND()<0.5,A1,RAND()))", false, 1],
      ["ISBLANK(IF(RAND()<0.5,A11,RAND()))&RAND()", "TRUE0.8", 2],
      ["ISNUMBER(IF(RAND()>0.5,RAND()+1,INDEX(A11,1)))", false, 1],
    ].forEach(([formula, expected, draws]) => assert.deepEqual(measured(String(formula)), [expected, draws], String(formula)));
  });

  it("leaves any other choice as it was read before", () => {
    [
      ["ISBLANK(IF(RAND()<0.5,A11:A12,RAND()))", false, 1],
      ["ISBLANK(IF(A1>0,A11,RAND()))", true, 0],
      ["ISBLANK(IF(RAND()>2,Sheet9!B2,A11))", "#REF!", 0],
      ["ISBLANK(SWITCH(RAND()<0.5,1,A11,Sheet9!A1))", false, 1],
      // A missing sheet's cell IFERROR catches reads as a filled cell holding its #REF! (#870).
      ["IFERROR(ISBLANK(IF(RAND()<2,Sheet9!A1,RAND())),RAND())", false, 1],
    ].forEach(([formula, expected, draws]) => assert.deepEqual(measured(String(formula)), [expected, draws], String(formula)));
  });
});

/** A reader evaluating each text from `values` and recording what it evaluated. */
function reading(values: Readonly<Record<string, FormulaValue>>): ChoiceReading & { readonly evaluated: string[] } {
  const evaluated: string[] = [];
  return {
    evaluated,
    takesArguments: (name, count) => name !== "IFS" || count >= 2,
    isSheet: (name) => name === "Sheet2",
    evaluate: (text) => {
      evaluated.push(text);
      return values[text] ?? 0;
    },
  };
}

/** A choice's text, what its arguments evaluate to, what it commits to, and the texts it evaluates. */
type DecidedRow = [string, Record<string, FormulaValue>, ReturnType<typeof committedChoice>, string[]];

describe("committedChoice", () => {
  it("decides each permitted choice once and names the cell it picks", () => {
    const rows: DecidedRow[] = [
      ["IF(RAND()<0.5,A11,RAND())", { "RAND()<0.5": true }, { cell: "A11" }, ["RAND()<0.5"]],
      ["IF(RAND()<0.5,A11,RAND())", { "RAND()<0.5": false, "RAND()": 0.8 }, { value: 0.8 }, ["RAND()<0.5", "RAND()"]],
      ["(CHOOSE(RANDBETWEEN(1,2),(A11),5))", { "RANDBETWEEN(1,2)": 1 }, { cell: "A11" }, ["RANDBETWEEN(1,2)"]],
      ["IFS(RAND(),Sheet2!A1,TRUE,RAND()+1)", { "RAND()": 0, TRUE: true }, { value: 0 }, ["RAND()", "TRUE", "RAND()+1"]],
      ['SWITCH(RANDBETWEEN(1,2),2,A11,"x")', { "RANDBETWEEN(1,2)": 1, "2": 2 }, { value: 0 }, ["RANDBETWEEN(1,2)", "2", '"x"']],
      ["IF(RAND()<0.5,A11)", { "RAND()<0.5": false }, { value: false }, ["RAND()<0.5"]],
      ["IF(RAND()<0.5,A11,RAND())", { "RAND()<0.5": NA_ERROR }, { value: NA_ERROR }, ["RAND()<0.5"]],
    ];
    rows.forEach(([text, values, expected, evaluated]) => {
      const reader = reading(values);
      assert.deepEqual(committedChoice(text, reader), expected, text);
      assert.deepEqual(reader.evaluated, evaluated, text);
    });
  });

  it("refuses any other text without evaluating anything", () => {
    [
      "",
      "A11",
      "RAND()",
      "IF(A1>0,A11,RAND())",
      "IF(RAND()<0.5,A11,INDEX(A11,1))",
      "IF(RAND()<0.5,A11:A12,RAND())",
      "IF(RAND()<0.5,5,RAND())",
      "IF(RAND()<0.5,XFE1,RAND())",
      "CHOOSE(1+RAND(),A11,XFE1,RAND())",
      "IFS(RAND(),A11,XFE1,RAND())",
      "SWITCH(RAND(),XFE1,A11,RAND())",
      "IF(RAND()<0.5,A11,Sheet9!A1)",
      "IF(RAND()<0.5,A11,(Sheet9!A1))",
      "IF(RAND()<0.5,A11,NOW())",
      "IF(RAND()<0.5,A11,RAND(),1)",
      "IF(RAND()<0.5,A11,RAND())+1",
      "SWITCH(RAND(),A1:A2,A11,RAND())",
      "IFERROR(RAND(),A11)",
      "LET(d,RAND(),IF(d,A11,RAND()))",
      "IF(-RAND(),A11,RAND())",
      "IF(RAND(1),A11,RAND())",
      "SUM(RAND(),A11)",
    ].forEach((text) => {
      const reader = reading({});
      const takes = { ...reader, takesArguments: (name: string, count: number) => (name === "IF" ? count <= 3 : true) };
      assert.equal(committedChoice(text, takes), undefined, text);
      assert.deepEqual(reader.evaluated, [], text);
    });
  });
});
