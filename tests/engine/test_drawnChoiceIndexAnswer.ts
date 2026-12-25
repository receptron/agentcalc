// A choice decided by a draw whose answer is INDEX of a reference at whole-number positions (`INDEX(A11,1)`) is held
// as one answering that reference written: its decider drawn once, ahead, as LET binding the decider reads the call.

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

const READER = decisionReader(["S", "Sheet2"]);
const heldTexts = (formula: string): string[] => decisionSpans(formula, READER).map(({ start, end }) => formula.slice(start, end));

describe("a choice decided by a draw answering INDEX of a written reference", () => {
  it("keeps the blank it picks, from one draw", () => {
    [
      ["ISBLANK(IFERROR(IF(RANDBETWEEN(1,1),INDEX(A11,1),0),RAND()))", true],
      ["ISBLANK(IF(RANDBETWEEN(1,1),INDEX(A11,1),0))", true],
      ['IF(RANDBETWEEN(1,1),INDEX(A11:A12,2,1),0)&"!"', "!"],
    ].forEach(([formula = "", expected]) => {
      const [native, scripted, draws] = measured(String(formula));
      assert.deepEqual([native, scripted, draws], [expected, expected, 1], String(formula));
    });
  });

  it("answers and draws as LET binding its decider", () => {
    [
      ["ISBLANK(IF(RAND()<0.5,INDEX(A11,1),0))", "LET(t,RAND()<0.5,ISBLANK(IF(t,INDEX(A11,1),0)))"],
      ["ISBLANK(IF(RAND()>0.5,INDEX(A11,1),0))", "LET(t,RAND()>0.5,ISBLANK(IF(t,INDEX(A11,1),0)))"],
      ["SUM(RAND(),ISBLANK(IF(RAND()<0.5,INDEX(A11:A12,2,1),0)))", "LET(r,RAND(),t,RAND()<0.5,SUM(r,ISBLANK(IF(t,INDEX(A11:A12,2,1),0))))"],
      ["ROWS(IF(RAND()<0.5,INDEX(A1:B3,0,1),{1;2}))", "LET(t,RAND()<0.5,ROWS(IF(t,INDEX(A1:B3,0,1),{1;2})))"],
      ['IF(RAND()<0.5,INDEX(A11,1),0)&"!"', 'LET(t,RAND()<0.5,IF(t,INDEX(A11,1),0)&"!")'],
      ["ISBLANK(CHOOSE(RANDBETWEEN(1,2),INDEX(Sheet2!A11,1),1))", "LET(t,RANDBETWEEN(1,2),ISBLANK(CHOOSE(t,INDEX(Sheet2!A11,1),1)))"],
    ].forEach(([formula = "", bound = ""]) => assert.deepEqual(measured(formula), measured(bound), formula));
  });

  it("holds only INDEX of a reference written on the grid at whole-number positions", () => {
    assert.deepEqual(heldTexts("ISBLANK(IF(RAND()<0.5,INDEX(A11,1),0))"), ["IF(RAND()<0.5,INDEX(A11,1),0)"]);
    assert.deepEqual(heldTexts("ISBLANK(IF(RAND()<0.5,INDEX(A11:B12,2,1),0))"), ["IF(RAND()<0.5,INDEX(A11:B12,2,1),0)"]);
    [
      "ISBLANK(IF(RAND()<0.5,INDEX(A11,A1),0))",
      "ISBLANK(IF(RAND()<0.5,INDEX(A11,1.5),0))",
      "ISBLANK(IF(RAND()<0.5,INDEX(A11,-1),0))",
      "ISBLANK(IF(RAND()<0.5,INDEX({1;2},1),0))",
      "ISBLANK(IF(RAND()<0.5,INDEX((A11,A12),1,1,2),0))",
      "ISBLANK(IF(RAND()<0.5,INDEX((A11,A12),1,1),0))",
      "ISBLANK(IF(RAND()<0.5,INDEX(XFE1,1),0))",
      "ISBLANK(IF(RAND()<0.5,INDEX(A11,1,1,1),0))",
      "ISBLANK(IF(RAND()<0.5,INDEX(A11),0))",
    ].forEach((formula) => assert.deepEqual(heldTexts(formula), [], formula));
  });
});
