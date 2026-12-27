// An aggregate reads a calculation over a held value that answers one value (a LET name, a drawn decider) as that
// calculation with the value's text written in place: one value, so a logical value it answers is counted.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer, expectAnswers } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const measured = (formula: string): { answer: unknown; draws: number } => withScriptedDraws([0.3, 0.8], () => answer(formula));

describe("an aggregate's argument calculated over a held value", () => {
  it("counts the logical value a LET-bound decider's inspection answers, as the decider written in place does", () => {
    expectAnswers([
      ["=LET(d,1,SUM(ISBLANK(IF(d,A11,5))))", 1],
      ["=SUM(ISBLANK(IF(1,A11,5)))", 1],
      ["=LET(d,1,MAX(ISBLANK(IF(d,A11,5))))", 1],
      ["=LET(d,1,SUM(ISBLANK(CHOOSE(d,A11,5))))", 1],
      ['=LET(d,1,SUM(ISNUMBER(IF(d,A1,"x"))))', 1],
      ["=LET(d,1,SUM(ISBLANK(IF(d,A11,5)),ABS(-1)))", 2],
    ]);
  });

  it("counts a logical value any calculation over a one-value name answers", () => {
    expectAnswers([
      ["=LET(d,1,SUM(ISNUMBER(d)))", 1],
      ["=LET(x,1,SUM(x>0))", 1],
      ["=LET(x,1,y,2,SUM(x<y))", 1],
      ["=LET(x,TRUE,SUM(NOT(x)))", 0],
      ["=LET(x,FALSE,SUM(NOT(x)))", 1],
      ["=LET(r,RAND(),SUM(ISNUMBER(r)))", 1],
      ["=LET(d,1,COUNT(ISNUMBER(d)))", 1],
      ["=LET(d,1,AVERAGE(ISNUMBER(d),3))", 2],
      ['=LET(x,"a",SUM(x&""))', "#VALUE!"],
    ]);
  });

  it("reads a drawn decider's inspection as the LET binding it does, with the same draws", () => {
    const cases: readonly (readonly [string, string, number])[] = [
      ["SUM(ISBLANK(IF(RAND()<2,A11,A1)))", "LET(b,RAND()<2,SUM(ISBLANK(IF(b,A11,A1))))", 1],
      ["SUM(ABS(-1),ISBLANK(IF(RAND()<2,A11,A1)))", "LET(b,RAND()<2,SUM(ABS(-1),ISBLANK(IF(b,A11,A1))))", 2],
    ];
    cases.forEach(([formula, bound, expected]) => {
      assert.deepEqual(measured(`=${formula}`), { answer: expected, draws: 1 }, formula);
      assert.deepEqual(measured(`=${bound}`), measured(`=${formula}`), bound);
    });
  });

  it("still reads a table, and a name read whole, as before", () => {
    expectAnswers([
      ["=LET(d,{1,2},SUM(ISNUMBER(d)))", 0],
      ["=LET(d,1,SUM(ISBLANK(IF(d,A11:A12,5))))", 0],
      ["=LET(d,1,SUM(ISNUMBER(d*{1,2})))", 0],
      ['=LET(x,"1",SUM(x))', 0],
      ['=LET(x,"1",SUM((x)))', 0],
      ["=LET(y,1>0,SUM(y))", 0],
    ]);
  });
});
