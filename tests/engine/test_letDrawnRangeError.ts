// A LET binding a draw, written whole at a range place, is read once and fails the call with the error it answers, as
// the same LET drawing nothing does: a name LET binds no longer reads as a callback the call may invoke.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

/** RAND's answers in turn. */
const SCRIPT = [0.3, 0.8, 0.6];

/** What `formula` (no `=`) answers on passedReferenceSheet, RAND answering SCRIPT, and the draws that one run took. */
const measured = (formula: string): [unknown, number] => {
  const { answer: answered, draws } = withScriptedDraws(SCRIPT, () => answer(`=${formula}`));
  return [answered, draws];
};

/** `formula` with its draw replaced by a call answering the script's first value. */
const drawless = (formula: string): string => formula.replaceAll("RAND()", "ABS(0.3)");

const LETS = [
  "LET(x,RAND(),x)",
  "LET(x,RAND(),x/0)",
  "LET(x,RAND(),IF(x<2,NA(),1))",
  "LET(x,RAND(),{1;2}*x)",
  "LET(x,RAND(),y,x*2,y/0)",
  "LET(x,RAND(),SUM(x,1)/0)",
  "LET(x,RAND(),x,x)",
];
const CALLERS = [
  'COUNTIF(L,"<1")',
  'SUMIF(L,"<1")',
  'AVERAGEIF(L,"<1")',
  'COUNTIFS(L,"<1")',
  'SUMIFS(A1:A2,L,"<1")',
  "MATCH(1,L,0)",
  "LOOKUP(1,L)",
  "COUNTBLANK(L)",
];

describe("a LET binding a draw at a range place", () => {
  it("answers as the same LET drawing nothing, drawing once", () => {
    const formulas = LETS.flatMap((written) => CALLERS.map((caller) => caller.replace("L", written)));
    const differing = formulas.filter((formula) => {
      const [answered, draws] = measured(formula);
      return JSON.stringify(answered) !== JSON.stringify(measured(drawless(formula))[0]) || draws > 1;
    });
    assert.deepEqual(differing, []);
  });

  it("answers the issue's rows", () => {
    assert.deepEqual(measured("COUNTIF(LET(x,RAND(),x/0),1)"), ["#DIV/0!", 1]);
    assert.deepEqual(measured("SUMIF(LET(x,RAND(),x/0),1)"), ["#DIV/0!", 1]);
  });

  it("keeps its error ahead of a later draw", () => {
    assert.deepEqual(measured("COUNTIF(LET(x,RAND(),x/0),1)&RAND()"), ["#DIV/0!", 1]);
  });
});

describe("a LET binding a reference beside a draw", () => {
  it("reads the reference, drawing once", () => {
    assert.deepEqual(measured('SUMIF(LET(x,A1:A2,y,RAND(),OFFSET(x,0,0)),">0")'), [12, 1]);
  });
});

describe("a drawing LET outside a range place", () => {
  // AGGREGATE reads no range place, so a LET there keeps its own reading (test_aggregateDrawnTables.ts).
  it("is read as before", () => {
    assert.deepEqual(measured("SUM(LET(x,RAND(),x/0))"), ["#DIV/0!", 1]);
  });
});

describe("a name a LAMBDA binds", () => {
  // A LAMBDA's names are a callback's arguments, so such an argument is read as before.
  it("still reads as a callback", () => {
    assert.deepEqual(measured("COUNTIF(LET(x,RAND(),MAP({1},LAMBDA(v,v/0))),1)"), [0, 1]);
  });
});
