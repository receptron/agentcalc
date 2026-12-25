// A choice decided by a draw is held, its decider drawn ahead of the formula, only while nothing written before it
// draws; after a draw it is read in turn, so every draw is taken in the order written, as LET binding them in that order.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { decisionReader } from "../../src/engine/decisionReader.ts";
import { decisionSpans } from "../../src/engine/heldDecisions.ts";
import "../../src/engine/index.ts";

/** RAND's answers in turn: a first draw of 0.3 decides `RAND()<0.5` TRUE, a second of 0.8 FALSE. */
const SCRIPT = [0.3, 0.8, 0.6, 0.1, 0.9];

/** What `formula` (no `=`) answers, RAND answering SCRIPT, and the draws that one run took. */
const measured = (formula: string): [unknown, number] => {
  const { answer: answered, draws } = withScriptedDraws(SCRIPT, () => answer(`=${formula}`));
  return [answered, draws];
};

/** The texts of the decisions `formula` holds. */
const held = (formula: string): string[] => decisionSpans(formula, decisionReader(["S", "Sheet2"])).map(({ start, end }) => formula.slice(start, end));

describe("a choice decided by a draw after another draw", () => {
  it("draws in the order written, as LET binding the draws in that order", () => {
    [
      ["SUM(RAND(),IF(RAND()<0.5,A1,B1))", "LET(a,RAND(),b,RAND()<0.5,SUM(a,IF(b,A1,B1)))"],
      ["RAND()+IF(RAND()<0.5,A1,B1)", "LET(a,RAND(),b,RAND()<0.5,a+IF(b,A1,B1))"],
      ["SUM(RANDBETWEEN(1,100),IF(RAND()<0.5,A1,B1))", "LET(a,RANDBETWEEN(1,100),b,RAND()<0.5,SUM(a,IF(b,A1,B1)))"],
      ["SUM(REDUCE(1,{100},RANDBETWEEN),IF(RAND()<0.5,A1,B1))", "LET(a,REDUCE(1,{100},RANDBETWEEN),b,RAND()<0.5,SUM(a,IF(b,A1,B1)))"],
      ["SUM(ROWS(LHS(1,3)),IF(RAND()<0.5,A1,B1))&RAND()", "LET(a,ROWS(LHS(1,3)),b,RAND()<0.5,SUM(a,IF(b,A1,B1))&RAND())"],
    ].forEach(([formula = "", bound = ""]) => assert.deepEqual(measured(formula), measured(bound), formula));
  });

  it("is held where it comes first, or only calls answering alike come before it", () => {
    [
      ["SUM(IF(RAND()<0.5,A1,B1),RAND())", "LET(b,RAND()<0.5,a,RAND(),SUM(IF(b,A1,B1),a))"],
      ["SUM(ABS(-1),ISBLANK(IF(RAND()<2,A11,A1)))", "LET(b,RAND()<2,SUM(ABS(-1),ISBLANK(IF(b,A11,A1))))"],
      ["SUM(ROWS(LHS(1,3,7)),ISBLANK(IF(RAND()<2,A11,A1)))", "LET(b,RAND()<2,SUM(ROWS(LHS(1,3,7)),ISBLANK(IF(b,A11,A1))))"],
    ].forEach(([formula = "", bound = ""]) => assert.deepEqual(measured(formula), measured(bound), formula));
  });
});

describe("decisionSpans", () => {
  it("holds every decision while nothing before one draws, in the order written", () => {
    assert.deepEqual(held("SUM(IF(RAND()<0.5,A1,B1),IF(RAND()<0.5,A2,B2))"), ["IF(RAND()<0.5,A1,B1)", "IF(RAND()<0.5,A2,B2)"]);
    assert.deepEqual(held("ISBLANK(IF(RAND()<2,A11,A1))+1"), ["IF(RAND()<2,A11,A1)"]);
  });

  it("holds none from the first decision a draw comes before, earlier ones kept", () => {
    assert.deepEqual(held("SUM(RAND(),IF(RAND()<0.5,A1,B1))"), []);
    assert.deepEqual(held("SUM(IF(RAND()<0.5,A1,B1),RAND(),IF(RAND()<0.5,A2,B2))"), ["IF(RAND()<0.5,A1,B1)"]);
    assert.deepEqual(held("SUM(IF(RAND()<0.5,A1,B1),NOW(),IF(RAND()<0.5,A2,B2))"), ["IF(RAND()<0.5,A1,B1)"]);
  });

  it("counts a draw handed by name, an unseeded sampler or an unknown call before it as a draw", () => {
    ["SUM(REDUCE(1,{1},RANDBETWEEN),IF(RAND()<0.5,A1,B1))", "SUM(ROWS(SAMPLE(A1:A3,2)),IF(RAND()<0.5,A1,B1))", "SUM(FOO(1),IF(RAND()<0.5,A1,B1))"].forEach(
      (formula) => assert.deepEqual(held(formula), [], formula),
    );
  });

  it("reads the text of a decision it does not hold as text before the next", () => {
    assert.deepEqual(held("SUM(IF(RAND()<0.5,1,2),IF(RAND()<0.5,A1,B1))"), []);
  });
});
