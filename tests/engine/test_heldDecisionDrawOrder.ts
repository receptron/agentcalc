// A choice decided by a draw is held, its decider drawn ahead of the formula; a direct draw read before it is held
// with it, so every draw is taken in the order written, as LET binding them in that order.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { decisionReader } from "../../src/engine/decisionReader.ts";
import { decisionSpans } from "../../src/engine/heldDecisions.ts";
import "../../src/engine/index.ts";

/** RAND's answers in turn: a first draw of 0.3 decides `RAND()<0.5` TRUE, a second of 0.8 FALSE. */
const SCRIPT = [0.3, 0.8, 0.6, 0.1, 0.9];

/** What `formula` (no `=`) answers from the engine's own stream, and the draws a run with RAND scripted takes. */
const measured = (formula: string): [unknown, number] => [answer(`=${formula}`), withScriptedDraws(SCRIPT, () => answer(`=${formula}`)).draws];

/** The texts `formula` holds. */
const held = (formula: string): string[] => decisionSpans(formula, decisionReader(["S", "Sheet2"])).map(({ start, end }) => formula.slice(start, end));

describe("a choice decided by a draw after a direct draw", () => {
  it("draws in the order written, as LET binding the draws in that order", () => {
    [
      ["SUM(RAND(),IF(RANDBETWEEN(1,100)>50,A1,A2))", "LET(r,RAND(),d,RANDBETWEEN(1,100)>50,SUM(r,IF(d,A1,A2)))"],
      ["SUM(RANDBETWEEN(1,100),IF(RAND()<0.5,A1,A2))", "LET(r,RANDBETWEEN(1,100),d,RAND()<0.5,SUM(r,IF(d,A1,A2)))"],
      ["SUM(RAND(),IF(IF(RAND()<0.5,{TRUE,TRUE},{FALSE,FALSE}),A1,A2))", "LET(r,RAND(),d,IF(RAND()<0.5,{TRUE,TRUE},{FALSE,FALSE}),SUM(r,IF(d,A1,A2)))"],
      ["RAND()+INDEX(IF(RAND()<0.5,A1,B1),1)", "LET(r,RAND(),d,RAND()<0.5,r+INDEX(IF(d,A1,B1),1))"],
      ["SUM(RAND()+IF(RAND()<0.5,A1,B1)+{1,2})", "LET(r,RAND(),d,RAND()<0.5,SUM(r+IF(d,A1,B1)+{1,2}))"],
      ["SUM(RAND(),ISBLANK(IF(RANDBETWEEN(1,100)>50,A11,A1)))", "LET(r,RAND(),d,RANDBETWEEN(1,100)>50,SUM(r,ISBLANK(IF(d,A11,A1))))"],
    ].forEach(([formula = "", bound = ""]) => assert.deepEqual(measured(formula), measured(bound), formula));
  });

  it("keeps a blank pick after a direct draw", () => {
    assert.deepEqual(measured(`SUM(RANDBETWEEN(1,1),IF(RANDBETWEEN(1,1),A11,A1)&"!")`), [1, 2]);
  });

  it("is held where it comes first, or only calls answering alike come before it", () => {
    [
      ["SUM(IF(RAND()<0.5,A1,B1),RAND())", "LET(b,RAND()<0.5,a,RAND(),SUM(IF(b,A1,B1),a))"],
      ["SUM(ABS(-1),ISBLANK(IF(RAND()<2,A11,A1)))", "LET(b,RAND()<2,SUM(ABS(-1),ISBLANK(IF(b,A11,A1))))"],
      ["SUM(ROWS(LHS(1,3,7)),ISBLANK(IF(RAND()<2,A11,A1)))", "LET(b,RAND()<2,SUM(ROWS(LHS(1,3,7)),ISBLANK(IF(b,A11,A1))))"],
      ["SUM(IF(FALSE,RAND(),1),IF(IF(RAND()<0.5,{TRUE,TRUE},{FALSE,FALSE}),A1,A2))", "LET(d,IF(RAND()<0.5,{TRUE,TRUE},{FALSE,FALSE}),SUM(1,IF(d,A1,A2)))"],
    ].forEach(([formula = "", bound = ""]) => assert.deepEqual(measured(formula), measured(bound), formula));
  });
});

describe("decisionSpans", () => {
  it("holds every decision, in the order written", () => {
    assert.deepEqual(held("SUM(IF(RAND()<0.5,A1,B1),IF(RAND()<0.5,A2,B2))"), ["IF(RAND()<0.5,A1,B1)", "IF(RAND()<0.5,A2,B2)"]);
    assert.deepEqual(held("ISBLANK(IF(RAND()<2,A11,A1))+1"), ["IF(RAND()<2,A11,A1)"]);
  });

  it("holds the direct draws read before the last decision with them", () => {
    assert.deepEqual(held("SUM(RAND(),IF(RAND()<0.5,A1,B1),RANDBETWEEN(1,9))"), ["RAND()", "IF(RAND()<0.5,A1,B1)"]);
    assert.deepEqual(held("SUM(IF(RAND()<0.5,A1,B1),RANDARRAY(2),IF(RAND()<0.5,A2,B2))"), ["IF(RAND()<0.5,A1,B1)", "RANDARRAY(2)", "IF(RAND()<0.5,A2,B2)"]);
    assert.deepEqual(held("ABS(RAND())+IF(RAND()<0.5,A1,B1)"), ["RAND()", "IF(RAND()<0.5,A1,B1)"]);
    assert.deepEqual(held("RANDBETWEEN(1,IF(RAND()<0.5,A3,B3))+IF(RAND()<0.5,A1,B1)"), ["RANDBETWEEN(1,IF(RAND()<0.5,A3,B3))", "IF(RAND()<0.5,A1,B1)"]);
  });

  it("holds the decisions alone where another draw may come before one", () => {
    [
      "SUM(REDUCE(1,{1},RANDBETWEEN),IF(RAND()<0.5,A1,B1))",
      "SUM(ROWS(SAMPLE(A1:A3,2)),IF(RAND()<0.5,A1,B1))",
      "SUM(FOO(1),IF(RAND()<0.5,A1,B1))",
      "SUM(NOW(),IF(RAND()<0.5,A1,B1))",
      "SUM(IF(FALSE,RAND(),1),IF(RAND()<0.5,A1,B1))",
      "SUM(MAKEARRAY(2,2,LAMBDA(r,c,RAND())),IF(RAND()<0.5,A1,B1))",
      "SUM(LET(x,RAND(),x),IF(RAND()<0.5,A1,B1))",
    ].forEach((formula) => assert.deepEqual(held(formula), [formula.slice(formula.lastIndexOf("IF(RAND()<0.5,A1"), -1)], formula));
  });

  it("holds no direct draw without a decision after it", () => {
    assert.deepEqual(held("SUM(RAND(),RANDBETWEEN(1,9))"), []);
  });
});
