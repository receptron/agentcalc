// A choice decided by a draw whose answers each take one read (a single value written, RAND(), NOW(), TODAY() or
// RANDBETWEEN) is held: its decider drawn once, ahead, as LET binding the decider reads the call.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { decisionReader } from "../../src/engine/decisionReader.ts";
import { decisionSpans, type DecisionReader } from "../../src/engine/heldDecisions.ts";
import "../../src/engine/index.ts";

/** RAND's answers in turn: a first draw of 0.3 decides `RAND()<0.5` TRUE, a second of 0.8 FALSE. */
const SCRIPT = [0.3, 0.8, 0.6, 0.1];

/** What `formula` (no `=`) answers from the engine's own stream, what it answers with RAND scripted, and the draws. */
const measured = (formula: string): [unknown, unknown, number] => {
  const scripted = withScriptedDraws(SCRIPT, () => answer(`=${formula}`));
  return [answer(`=${formula}`), scripted.answer, scripted.draws];
};

/** The text of each span `decisionSpans` holds in `formula`, in order. */
const spanTexts = (formula: string, reader: DecisionReader): string[] => decisionSpans(formula, reader).map(({ start, end }) => formula.slice(start, end));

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
      ["IF(1/0+RAND(),A11,RAND())", "LET(t,1/0+RAND(),IF(t,A11,RAND()))"],
      ["ISBLANK(IF(rand()<+$A$1*100%,A11,RAND()))", "LET(t,rand()<+$A$1*100%,ISBLANK(IF(t,A11,RAND())))"],
      ['ISBLANK(IF(RAND()&"ab"<>"z",A11,RAND()))', 'LET(t,RAND()&"ab"<>"z",ISBLANK(IF(t,A11,RAND())))'],
      ["NOT(ISNUMBER(N(IF(RAND()<0.5,A11,RAND()))))", "LET(t,RAND()<0.5,NOT(ISNUMBER(N(IF(t,A11,RAND())))))"],
      ["CHOOSE(RANDBETWEEN(1,3),A11,RAND(),A1)", "LET(t,RANDBETWEEN(1,3),CHOOSE(t,A11,RAND(),A1))"],
      ["CHOOSE(RANDBETWEEN(5,5),A11,RAND())", "LET(t,RANDBETWEEN(5,5),CHOOSE(t,A11,RAND()))"],
      ["SWITCH(RANDBETWEEN(3,3),1,A11,2,RAND())", "LET(t,RANDBETWEEN(3,3),SWITCH(t,1,A11,2,RAND()))"],
      ["SUM(RAND(),IF(RAND()<0.5,A1,RAND()))", "LET(r,RAND(),t,RAND()<0.5,SUM(r,IF(t,A1,RAND())))"],
      ["ISREF(IF(RAND()<0.5,A1,RAND()))", "LET(t,RAND()<0.5,ISREF(IF(t,A1,RAND())))"],
      ["IF(RAND()<0.5,Sheet2!A1,RAND())", "LET(t,RAND()<0.5,IF(t,Sheet2!A1,RAND()))"],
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

  it("keeps the choice around one it does not hold, as before", () => {
    const formula = "IF(IF(RAND()<2,A1,RAND()),A11,A2)&RAND()";
    assert.deepEqual(measured(formula), measured("LET(t,IF(RAND()<2,A1,RAND()),IF(t,A11,A2)&RAND())"));
    assert.deepEqual(spanTexts(formula, decisionReader(["S", "Sheet2"])), ["IF(IF(RAND()<2,A1,RAND()),A11,A2)"]);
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

  it("is held as one span, with a leading draw ahead of it", () => {
    const reader = decisionReader(["S", "Sheet2"]);
    [
      ["ISBLANK(IF(RANDBETWEEN(1,1),A11,NOW()))", ["IF(RANDBETWEEN(1,1),A11,NOW())"]],
      ["CHOOSE(RAND()+1,,A1,TODAY())", ["CHOOSE(RAND()+1,,A1,TODAY())"]],
      ["IF(RAND()<0.5,A1,RANDBETWEEN(1,A2))", ["IF(RAND()<0.5,A1,RANDBETWEEN(1,A2))"]],
      ["SUM(RAND(),IF(RAND()<0.5,A1,RAND()))", ["RAND()", "IF(RAND()<0.5,A1,RAND())"]],
    ].forEach(([formula = "", spans]) => assert.deepEqual(spanTexts(String(formula), reader), spans, String(formula)));
  });

  it("keeps the choices held before where one it would hold sits in a decider", () => {
    const formula = "SUM(IF(IF(RAND()>2,A1,RAND())>0.7,A1,A2),IF(RAND()>0.7,B1,B3))";
    assert.deepEqual(spanTexts(formula, decisionReader(["S", "Sheet2"])), ["IF(IF(RAND()>2,A1,RAND())>0.7,A1,A2)", "IF(RAND()>0.7,B1,B3)"]);
    assert.deepEqual(measured(formula).slice(1), [23, 3]);
  });
});

describe("a choice with an answer that may answer anew in more than one read", () => {
  it("is not held, as before", () => {
    const reader = decisionReader(["S", "Sheet2"]);
    [
      "SWITCH(RANDBETWEEN(1,2),1,A11,2,RAND()+10)",
      'IF(RAND()>0.5,A11,"x"&RAND())',
      "IF(RAND()<2,INDEX(A1:A3,RANDBETWEEN(1,3)),A1)",
      "IF(RAND()>2,A1,MAP(1,RANDBETWEEN))",
      "SUM(IF(RAND()>2,A1,10*RAND()),CHOOSE(RAND()*0+{1,1},RAND(),A1))",
      "SUMIF(A1,1,IF(RAND()<2,OFFSET(A1,0,0)+RAND(),A1))",
      "SUM(ISREF(IF(RAND()<2,OFFSET(A1,0,0)+RAND(),A1)#),IF(RAND()>2,A1,10*RAND()))",
      "ISBLANK(IF(RAND()<2,A11,RANDARRAY(5)))",
      "IF(RAND()<0.5,A1,RANDBETWEEN(1,A1:A5))",
      "IF(RAND()<0.5,A1,RAND(1))",
      "ISBLANK(IF(RAND()<2,A11,RAND(,)))",
      "ISBLANK(IF(RANDBETWEEN(1,1),A11,RANDBETWEEN(1,,2)))",
    ].forEach((formula) => assert.deepEqual(decisionSpans(formula, reader), [], formula));
  });

  it("is not held inside a call that may read it more than once", () => {
    const reader = decisionReader(["S", "Sheet2"]);
    [
      "SUM(INDEX(IF(RAND()<2,RAND(),A1),{1,1}))",
      "ABS(IF(RAND()<2,RAND(),A1))",
      "CHOOSE(IF(RAND()<2,RAND(),A1)+1,1,2)",
      "MATCH(1,IF(RAND()<2,RAND(),A1),0)",
    ].forEach((formula) => assert.deepEqual(decisionSpans(formula, reader), [], formula));
  });

  it("is not held where its decider may answer more than one value", () => {
    const reader = decisionReader(["S", "Sheet2"]);
    [
      ["SUM(IF(RAND()*0+{1,1},RAND(),A1))", []],
      ["SUM(IF(RAND()<{0.5,0.9},A1,RAND()))", []],
      ["SUM(CHOOSE(RAND()*0+{1,1},RAND(),A1),IF(RAND()<0.7,A1,A2))", ["IF(RAND()<0.7,A1,A2)"]],
      ["IF(RAND()<A1:A2,A11,RAND())", []],
      ["IF(RAND()<x,A11,RAND())", []],
      ["IF(NA()+RAND(),A11,RAND())", []],
      ["IF(RAND()<XFE1,RAND(),A1)", []],
      ["IF(RAND()<A1048577,RAND(),A1)", []],
      ["ISBLANK(IF(RAND()<Sheet2!A1,A11,RAND()))", []],
      ["ISBLANK(IF(RANDBETWEEN((1),1),A11,RAND()))", []],
    ].forEach(([formula = "", spans]) => assert.deepEqual(spanTexts(String(formula), reader), spans, String(formula)));
  });

  it("answers and draws as before", () => {
    [
      ["ROWS(CHOOSE(RANDBETWEEN(1,1),RAND(),A1,INDEX(A1:A5,RAND()*0)))", [1, 3]],
      ["INDEX(IF(RAND()<2,A1:A5+RAND(),A1),2)", [11.8, 2]],
      ["SUM(ISBLANK(IF(RAND()<2,A11,OFFSET(A1,RAND()*0,0))),IF(RAND()>2,A1,RAND()))", [0.6, 3]],
      ["ISBLANK(IF(RAND()<2,A11,RANDARRAY(5)))", [false, 1]],
      ["SUM(IF(RAND()*0+{1,1},RAND(),A1))", [0.9, 4]],
      ["ISBLANK(IF(RAND()<2,A11,RAND(,)))", [false, 1]],
      ["SUM(INDEX(IF(RAND()<2,RAND(),A1),{1,1}))", [0.9, 4]],
    ].forEach(([formula = "", expected]) => assert.deepEqual(measured(String(formula)).slice(1), expected, String(formula)));
  });
});
