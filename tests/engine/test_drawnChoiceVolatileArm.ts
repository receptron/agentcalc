// A choice decided by a draw, an answer of which may answer anew, is held: its decider drawn once, ahead, as LET binding
// the decider reads the call.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { decisionReader } from "../../src/engine/decisionReader.ts";
import { decisionSpans } from "../../src/engine/heldDecisions.ts";
import "../../src/engine/index.ts";

/** RAND's answers in turn: a first draw of 0.3 decides `RAND()<0.5` TRUE, a second of 0.8 FALSE. */
const SCRIPT = [0.3, 0.8, 0.6, 0.1];

/** What `formula` (no `=`) answers from the engine's own stream, what it answers with RAND scripted, and the draws. */
const measured = (formula: string): [unknown, unknown, number] => {
  const scripted = withScriptedDraws(SCRIPT, () => answer(`=${formula}`));
  return [answer(`=${formula}`), scripted.answer, scripted.draws];
};

describe("a choice decided by a draw with an answer that may answer anew", () => {
  it("keeps the blank it picks, from one draw", () => {
    [
      ["ISBLANK(IF(RANDBETWEEN(1,1),A11,NOW()))", true],
      ["IF(ISBLANK(IF(RANDBETWEEN(1,1),A11,NOW())),1,1/0)", 1],
      ['IF(RANDBETWEEN(1,1),A11,RAND())&"!"', "!"],
      ["ISBLANK(CHOOSE(RANDBETWEEN(1,1),A11,RAND()))", true],
      ["ISBLANK(IFS(RANDBETWEEN(1,1)=1,A11,TRUE,RAND()))", true],
      ["ISBLANK(SWITCH(RANDBETWEEN(1,1),1,A11,RAND()))", true],
    ].forEach(([formula = "", expected]) => {
      const [native, scripted, draws] = measured(String(formula));
      assert.deepEqual([native, scripted], [expected, expected], String(formula));
      assert.equal(draws, 1, String(formula));
    });
  });

  it("answers and draws as LET binding its decider", () => {
    [
      ['IF(RAND()<0.5,A11,RAND())&"!"', 'LET(t,RAND()<0.5,IF(t,A11,RAND())&"!")'],
      ["IF(RAND()>0.5,A11,RAND())+1", "LET(t,RAND()>0.5,IF(t,A11,RAND())+1)"],
      ["IF(RAND()>0.5,A11)", "LET(t,RAND()>0.5,IF(t,A11))"],
      ["IF(NA()+RAND(),A11,RAND())", "LET(t,NA()+RAND(),IF(t,A11,RAND()))"],
      ["CHOOSE(RANDBETWEEN(1,3),A11,RAND(),A1)", "LET(t,RANDBETWEEN(1,3),CHOOSE(t,A11,RAND(),A1))"],
      ["CHOOSE(RANDBETWEEN(5,5),A11,RAND())", "LET(t,RANDBETWEEN(5,5),CHOOSE(t,A11,RAND()))"],
      ["SUM(IF(RAND()<{0.5,0.9},A1,RAND()))", "LET(t,RAND()<{0.5,0.9},SUM(IF(t,A1,RAND())))"],
      ["SWITCH(RANDBETWEEN(1,2),1,A11,2,RAND()+10)", "LET(t,RANDBETWEEN(1,2),SWITCH(t,1,A11,2,RAND()+10))"],
      ["SWITCH(RANDBETWEEN(3,3),1,A11,2,RAND())", "LET(t,RANDBETWEEN(3,3),SWITCH(t,1,A11,2,RAND()))"],
      ["SUM(RAND(),IF(RAND()<0.5,A1,RAND()))", "LET(r,RAND(),t,RAND()<0.5,SUM(r,IF(t,A1,RAND())))"],
      ['IF(RAND()>0.5,A11,"x"&RAND())', 'LET(t,RAND()>0.5,IF(t,A11,"x"&RAND()))'],
      ["ISREF(IF(RAND()<0.5,A1,RAND()))", "LET(t,RAND()<0.5,ISREF(IF(t,A1,RAND())))"],
      ["IF(RAND()<0.5,Sheet2!A1,RAND())", "LET(t,RAND()<0.5,IF(t,Sheet2!A1,RAND()))"],
      ["IF(RAND()<2,INDEX(A1:A3,RANDBETWEEN(1,3)),A1)", "LET(t,RAND()<2,IF(t,INDEX(A1:A3,RANDBETWEEN(1,3)),A1))"],
      ["IF(RAND()>2,A1,MAP(1,RANDBETWEEN))", "LET(t,RAND()>2,IF(t,A1,MAP(1,RANDBETWEEN)))"],
      ["SUM(CHOOSE(RAND()*0+{1,1},RAND(),A1),IF(RAND()<0.7,A1,A2))", "LET(c,RAND()*0+{1,1},d,RAND()<0.7,SUM(CHOOSE(c,RAND(),A1),IF(d,A1,A2)))"],
      ["SUM(IF(RAND()>2,A1,10*RAND()),CHOOSE(RAND()*0+{1,1},RAND(),A1))", "LET(c,RAND()>2,d,RAND()*0+{1,1},SUM(IF(c,A1,10*RAND()),CHOOSE(d,RAND(),A1)))"],
      ["SUMIF(A1,1,IF(RAND()<2,OFFSET(A1,0,0)+RAND(),A1))", "LET(t,RAND()<2,SUMIF(A1,1,IF(t,OFFSET(A1,0,0)+RAND(),A1)))"],
      ["SUMIFS(IF(RAND()<2,OFFSET(A1,0,0)+RAND(),A1),A1,1)", "LET(t,RAND()<2,SUMIFS(IF(t,OFFSET(A1,0,0)+RAND(),A1),A1,1))"],
      [
        "SUM(ISREF(IF(RAND()<2,OFFSET(A1,0,0)+RAND(),A1)#),IF(RAND()>2,A1,10*RAND()))",
        "LET(t,RAND()<2,u,RAND()>2,SUM(ISREF(IF(t,OFFSET(A1,0,0)+RAND(),A1)#),IF(u,A1,10*RAND())))",
      ],
      ["SUM(IF(RAND()<0.5,A1,RAND()),IF(RAND()<0.5,A2,RAND()))", "LET(c,RAND()<0.5,d,RAND()<0.5,SUM(IF(c,A1,RAND()),IF(d,A2,RAND())))"],
    ].forEach(([formula = "", bound = ""]) => assert.deepEqual(measured(formula), measured(bound), formula));
  });
});

describe("a held choice with an answer that may answer anew", () => {
  it("reads an answer left empty as 0", () => {
    ["CHOOSE(RAND()+1,,A1,RAND())", "IFS(RAND()<2,,TRUE,A1,FALSE,RAND())", "SWITCH(RAND()<2,TRUE,,FALSE,A1,RAND())"].forEach((formula) =>
      assert.deepEqual(measured(formula), [0, 0, 1], formula),
    );
  });

  it("calls a helper handed a draw in the answer it picks", () => {
    assert.deepEqual(measured("IF(RAND()>2,A1,MAP(1,2,RANDBETWEEN))").slice(1), [1, 2]);
  });

  it("keeps the choice around one it does not hold, as before", () => {
    const formula = "IF(IF(RAND()<2,A1,RAND()),A11,A2)&RAND()";
    assert.deepEqual(measured(formula), measured("LET(t,IF(RAND()<2,A1,RAND()),IF(t,A11,A2)&RAND())"));
    assert.deepEqual(
      decisionSpans(formula, decisionReader(["S", "Sheet2"])).map(({ start, end }) => formula.slice(start, end)),
      ["IF(IF(RAND()<2,A1,RAND()),A11,A2)"],
    );
  });

  it("is not held beside a range answer, as before", () => {
    const reader = decisionReader(["S", "Sheet2"]);
    ["ROWS(SWITCH(RANDBETWEEN(1,1),1,RAND(),A1:A12))", "COUNTA(TRIMRANGE(IF(RAND()<2,RAND(),A1:A12)))"].forEach((formula) => {
      assert.deepEqual(decisionSpans(formula, reader), [], formula);
      assert.deepEqual(measured(formula).slice(1), [1, formula.startsWith("ROWS") ? 3 : 2], formula);
    });
  });

  it("is not held where another draw may come around it, as before", () => {
    [
      ["SUM(1+RAND(),IF(RAND()<0.5,A1,RAND()))", "LET(a,1+RAND(),t,RAND()<0.5,SUM(a,IF(t,A1,RAND())))"],
      ["SUM(RAND(),1+RAND(),IF(RAND()<0.5,A1,RAND()))", "LET(r,RAND(),a,1+RAND(),t,RAND()<0.5,SUM(r,a,IF(t,A1,RAND())))"],
    ].forEach(([formula = "", bound = ""]) => assert.deepEqual(measured(formula), measured(bound), formula));
    const reader = decisionReader(["S", "Sheet2"]);
    assert.deepEqual(decisionSpans("SUM(1+RAND(),IF(RAND()<0.5,A1,RAND()))", reader), []);
  });

  it("is held as one span", () => {
    const reader = decisionReader(["S", "Sheet2"]);
    ["IF(RAND()<2,INDEX(A1:A3,RANDBETWEEN(1,3)),A1)", "IF(RAND()<2,A1,MAP(1,RANDBETWEEN))", "ISBLANK(IF(RANDBETWEEN(1,1),A11,NOW()))"].forEach((formula) => {
      const choice = formula.slice(formula.indexOf("IF("), formula.startsWith("ISBLANK") ? -1 : undefined);
      assert.deepEqual(
        decisionSpans(formula, reader).map(({ start, end }) => formula.slice(start, end)),
        [choice],
        formula,
      );
    });
  });
});
