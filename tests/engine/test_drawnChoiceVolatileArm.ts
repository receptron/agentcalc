// A choice decided by a draw whose answers draw nothing when read again (a single value written, NOW() or TODAY()) is
// held: its decider drawn once, ahead, as LET binding the decider reads the call.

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

const READER = decisionReader(["S", "Sheet2"]);

describe("a choice decided by a draw with an answer that reads the clock", () => {
  it("keeps the blank it picks, from one draw", () => {
    [
      ["ISBLANK(IF(RANDBETWEEN(1,1),A11,NOW()))", true],
      ["IF(ISBLANK(IF(RANDBETWEEN(1,1),A11,NOW())),1,1/0)", 1],
      ['IF(RANDBETWEEN(1,1),A11,NOW())&"!"', "!"],
      ["ISBLANK(IF(RANDBETWEEN(1,1),A11,TODAY()))", true],
      ["ISBLANK(CHOOSE(RANDBETWEEN(1,1),A11,NOW()))", true],
      ["ISBLANK(IFS(RANDBETWEEN(1,1)=1,A11,TRUE,NOW()))", true],
      ["ISBLANK(SWITCH(RANDBETWEEN(1,1),1,A11,NOW()))", true],
    ].forEach(([formula = "", expected]) => {
      const [native, scripted, draws] = measured(String(formula));
      assert.deepEqual([native, scripted], [expected, expected], String(formula));
      assert.equal(draws, 1, String(formula));
    });
  });

  it("answers and draws as LET binding its decider", () => {
    [
      ["ISBLANK(IF(RAND()<0.5,A11,NOW()))", "LET(t,RAND()<0.5,ISBLANK(IF(t,A11,NOW())))"],
      ["ISBLANK(IF(RAND()>0.5,A11,NOW()))", "LET(t,RAND()>0.5,ISBLANK(IF(t,A11,NOW())))"],
      ["ISBLANK(IF(RAND()>0.5,A11))", "LET(t,RAND()>0.5,ISBLANK(IF(t,A11)))"],
      ["ISBLANK(IF(1/0+RAND(),A11,NOW()))", "LET(t,1/0+RAND(),ISBLANK(IF(t,A11,NOW())))"],
      ["ISBLANK(CHOOSE(RANDBETWEEN(1,3),A11,NOW(),A1))", "LET(t,RANDBETWEEN(1,3),ISBLANK(CHOOSE(t,A11,NOW(),A1)))"],
      ["ISBLANK(CHOOSE(RANDBETWEEN(5,5),A11,TODAY()))", "LET(t,RANDBETWEEN(5,5),ISBLANK(CHOOSE(t,A11,TODAY())))"],
      ["ISBLANK(SWITCH(RANDBETWEEN(3,3),1,A11,2,NOW()))", "LET(t,RANDBETWEEN(3,3),ISBLANK(SWITCH(t,1,A11,2,NOW())))"],
      ["SUM(RAND(),ISBLANK(IF(RAND()<0.5,A11,NOW())))", "LET(r,RAND(),t,RAND()<0.5,SUM(r,ISBLANK(IF(t,A11,NOW()))))"],
      ["ISREF(IF(RAND()<0.5,A1,NOW()))", "LET(t,RAND()<0.5,ISREF(IF(t,A1,NOW())))"],
      ["ISBLANK(IF(RAND()<0.5,Sheet2!A11,NOW()))", "LET(t,RAND()<0.5,ISBLANK(IF(t,Sheet2!A11,NOW())))"],
      [
        "SUM(ISBLANK(IF(RAND()<0.5,A11,NOW())),ISBLANK(IF(RAND()<0.5,A12,NOW())))",
        "LET(c,RAND()<0.5,d,RAND()<0.5,SUM(ISBLANK(IF(c,A11,NOW())),ISBLANK(IF(d,A12,NOW()))))",
      ],
      ["N(IF(RAND()<2,NOW(),A1)+1)>1", "LET(t,RAND()<2,N(IF(t,NOW(),A1)+1)>1)"],
      ["ISREF(IFERROR(IF(RAND()<2,NOW(),A1),A1:A3))", "LET(t,RAND()<2,ISREF(IFERROR(IF(t,NOW(),A1),A1:A3)))"],
      ["SUM(IF(RAND()*0+{1,1},NOW(),A1))>1", "LET(t,RAND()*0+{1,1},SUM(IF(t,NOW(),A1))>1)"],
      ["SUM(INDEX(IF(RAND()<2,NOW(),A1),{1,1}))>1", "LET(t,RAND()<2,SUM(INDEX(IF(t,NOW(),A1),{1,1}))>1)"],
      ["ABS(ISBLANK(IF(RAND()<2,A11,NOW())))", "LET(t,RAND()<2,ABS(ISBLANK(IF(t,A11,NOW()))))"],
    ].forEach(([formula = "", bound = ""]) => assert.deepEqual(measured(formula), measured(bound), formula));
  });

  it("reads an answer left empty as 0", () => {
    ["CHOOSE(RAND()+1,,A1,NOW())", "IFS(RAND()<2,,TRUE,A1,FALSE,NOW())", "SWITCH(RAND()<2,TRUE,,FALSE,A1,NOW())"].forEach((formula) =>
      assert.deepEqual(measured(formula), [0, 0, 1], formula),
    );
  });
});

describe("the spans held with an answer that reads the clock", () => {
  it("hold the choice, a leading draw ahead of it", () => {
    [
      ["ISBLANK(IF(RANDBETWEEN(1,1),A11,NOW()))", ["IF(RANDBETWEEN(1,1),A11,NOW())"]],
      ["CHOOSE(RAND()+1,,A1,TODAY())", ["CHOOSE(RAND()+1,,A1,TODAY())"]],
      ['CHOOSE(RAND()+1,A11,1,TRUE,"x",NOW())', ['CHOOSE(RAND()+1,A11,1,TRUE,"x",NOW())']],
      ["SUM(RAND(),ISBLANK(IF(RAND()<0.5,A11,NOW())))", ["RAND()", "IF(RAND()<0.5,A11,NOW())"]],
    ].forEach(([formula = "", spans]) => assert.deepEqual(spanTexts(String(formula), READER), spans, String(formula)));
  });

  it("keep the choices held before around one", () => {
    [
      ["IF(IF(RAND()<2,A1,NOW()),A11,A2)&RAND()", ["IF(IF(RAND()<2,A1,NOW()),A11,A2)"]],
      ["SUM(IF(IF(RAND()>2,A1,NOW())>0.7,A1,A2),IF(RAND()>0.7,B1,B3))", ["IF(IF(RAND()>2,A1,NOW())>0.7,A1,A2)", "IF(RAND()>0.7,B1,B3)"]],
      ["SUM(RAND(),IF(IF(RAND()<2,A1,NOW()),A11,A2))", ["RAND()", "IF(IF(RAND()<2,A1,NOW()),A11,A2)"]],
    ].forEach(([formula = "", spans]) => assert.deepEqual(spanTexts(String(formula), READER), spans, String(formula)));
    assert.deepEqual(measured("SUM(IF(IF(RAND()>2,A1,NOW())>0.7,A1,A2),IF(RAND()>0.7,B1,B3))").slice(1), [3, 2]);
  });

  it("hold the choice beside a choice held before", () => {
    const formula = "SUM(IF(RAND()<0.5,A1,TODAY()),IF(RAND()<0.7,B1,B3))";
    assert.deepEqual(spanTexts(formula, READER), ["IF(RAND()<0.5,A1,TODAY())", "IF(RAND()<0.7,B1,B3)"]);
    assert.deepEqual(measured(formula).slice(1), [23, 2]);
  });

  it("hold nothing where the decider may choose a function, as before", () => {
    [
      ["SUM(IF(CHOOSE(1+RAND(),1,SUM),A1,TODAY()),IF(RAND()<0.7,B1,B3))", 3],
      ["SUM(IF(IF(RAND()<0.5,1,LAMBDA(x,x)),A1,TODAY()),IF(RAND()<0.7,B1,B3))", "#CALC!"],
      ["SUM(IF(+CHOOSE(1+RAND(),1,SUM),A1,TODAY()),IF(RAND()<0.7,B1,B3))", 3],
    ].forEach(([formula = "", expected]) => {
      assert.deepEqual(spanTexts(String(formula), READER), ["IF(RAND()<0.7,B1,B3)"], String(formula));
      assert.deepEqual(measured(String(formula)).slice(1), [expected, 2], String(formula));
    });
  });
});

describe("the spans held with an answer that reads the clock, where they would read otherwise", () => {
  it("hold only main's spans where a choice held before has a decider LET binds otherwise", () => {
    [
      "IF(CHOOSE(1+RAND(),1,SUM),A1,A2)",
      "IF(IF(RAND()<0.9,1,(A1,B1)),A1,A2)",
      "IF(+CHOOSE(1+RAND(),1,SUM),A1,A2)",
      "IF(IF(RAND()<0.9,1,(+A1,B1)),A1,A2)",
    ].forEach((sibling) => {
      const formula = `SUM(IF(RAND()<2,A1,TODAY()),${sibling},IF(RAND()<0.7,B1,B3))`;
      assert.deepEqual(spanTexts(formula, READER), [sibling, "IF(RAND()<0.7,B1,B3)"], formula);
      assert.deepEqual(measured(formula).slice(1), [24, 3], formula);
    });
  });
});

describe("the spans held with an answer that reads the clock, where the evaluator rewrites the formula", () => {
  it("hold only main's spans where a range chain is written", () => {
    [
      ["LET(x,A1,SUM(IF(IF(RAND()<0.9,1,(x:B1:C1,B1)),A1,TODAY()),IF(RAND()<0.7,B1,B3)))", [3, 2]],
      ["LET(x,A1,SUM(IF(RAND()<2,A1,TODAY()),IF(IF(RAND()<0.9,1,(x:B1:C1,B1)),A1,A2),IF(RAND()<0.5,B1,B3)))", [24, 3]],
    ].forEach(([formula = "", expected]) => assert.deepEqual(measured(String(formula)).slice(1), expected, String(formula)));
    assert.deepEqual(spanTexts("SUM(IF(RAND()<2,A11,TODAY()),A1:B1:C1)", READER), []);
  });

  it("hold only main's spans where a unary plus is written", () => {
    assert.deepEqual(spanTexts("SUM(+1,IF(RAND()<2,A11,TODAY()))", READER), []);
    assert.deepEqual(spanTexts("SUM(1,IF(RAND()<2,A11,TODAY()))", READER), ["IF(RAND()<2,A11,TODAY())"]);
    const blank = "ISBLANK(IF(RAND()<2,+A11,TODAY()))";
    [
      [`SUM(--ISBLANK(IF(${blank},A11,NOW())),IF(RAND()<0.7,B1,B3))`, "IF(RAND()<0.7,B1,B3)", 2],
      [`SUM(--ISBLANK(IF(RAND()<0.7,A11,TODAY())),IF(${blank},B1,B3))`, `IF(${blank},B1,B3)`, 22],
    ].forEach(([formula = "", span, expected]) => {
      assert.deepEqual(spanTexts(String(formula), READER), [span], String(formula));
      assert.deepEqual(measured(String(formula)).slice(1), [expected, 2], String(formula));
    });
  });

  it("hold nothing where a draw is handed to a helper elsewhere, as before", () => {
    assert.deepEqual(spanTexts("SUM(REDUCE(1,{9},RANDBETWEEN),IF(RAND()<2,A1,TODAY()))", READER), []);
  });

  it("hold nothing where a sampler is named elsewhere, as before", () => {
    assert.deepEqual(spanTexts("SUM(REDUCE(1,{1},LHS)*0,IF(RAND()<0.5,A1,TODAY()))", READER), []);
  });

  it("hold nothing where the decider may write a union, as before", () => {
    const formula = "SUM(IF(IF(RAND()<0.5,1,(A1,B1)),A1,TODAY()),IF(RAND()<0.7,B1,B3))";
    assert.deepEqual(spanTexts(formula, READER), ["IF(RAND()<0.7,B1,B3)"]);
    assert.deepEqual(measured(formula).slice(1), ["#VALUE!", 3]);
    const plus = "SUM(IF(IF(RAND()<0.9,1,(+A1,B1)),A1,TODAY()),IF(RAND()<0.7,B1,B3))";
    assert.deepEqual(spanTexts(plus, READER), ["IF(RAND()<0.7,B1,B3)"]);
    assert.deepEqual(measured(plus).slice(1), [3, 2]);
  });

  it("hold nothing where another draw or clock is left, as before", () => {
    assert.deepEqual(spanTexts("IF(RAND()<2,A11,TODAY())+NOW()", READER), []);
    const formula = "SUM(1+RAND(),ISBLANK(IF(RAND()<0.5,A11,NOW())))";
    assert.deepEqual(spanTexts(formula, READER), []);
    assert.deepEqual(measured(formula), measured("LET(a,1+RAND(),t,RAND()<0.5,SUM(a,ISBLANK(IF(t,A11,NOW()))))"));
  });

  it("hold nothing beside a range answer or a name spelled as a cell past the grid, as before", () => {
    ["ROWS(IF(RAND()<2,NOW(),A1:A12))", "ISBLANK(CHOOSE(RAND()+1,A11,XFE1,NOW()))"].forEach((formula) =>
      assert.deepEqual(spanTexts(formula, READER), [], formula),
    );
  });

  it("hold nothing with an answer that draws, as before", () => {
    [
      "ISBLANK(IF(RANDBETWEEN(1,1),A11,RAND()))",
      "IF(RAND()<2,A1,RANDBETWEEN(1,2))",
      "ISBLANK(IF(RAND()<2,A11,NOW()+RAND()))",
      "IF(RAND()<2,A11,NOW(1))",
    ].forEach((formula) => assert.deepEqual(spanTexts(formula, READER), [], formula));
  });
});
