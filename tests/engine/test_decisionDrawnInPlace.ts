// Where the drawn decision of a whole cell formula after an unheld draw is drawn in its place (decisionDrawnInPlace.ts):
// only #1045's shapes are permitted, and near misses of each keep main's holds. The rule rejects safe formulas on purpose.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { drawnInPlace, isPlainDecision, isReadOnce, isTableChoice } from "../../src/engine/decisionDrawnInPlace.ts";
import { decisionReader } from "../../src/engine/decisionReader.ts";
import { decisionSpans, spansInWrittenOrder } from "../../src/engine/heldDecisions.ts";
import "../../src/engine/index.ts";

const DECISION = "IF(RAND()<0.5,A1,B1)";
const SCRIPTS = [
  [0.4, 0.7, 0.2, 0.9],
  [0.9, 0.2, 0.6, 0.3],
];

/** `drawnInPlace` with `DECISION` the one decision moved, found where it is last written in `formula`. */
const movesDecision = (formula: string): boolean => {
  const start = formula.lastIndexOf(DECISION);
  return drawnInPlace(formula, [{ start, end: start + DECISION.length }]);
};

/** What `formula` (with `=`) answers and draws under each script. */
const drawn = (formula: string): unknown[] => SCRIPTS.map((script) => withScriptedDraws(script, () => answer(formula)));

describe("drawnInPlace", () => {
  it("permits SUM whose last argument is the decision, every other argument read once", () => {
    [
      `SUM(RAND(),${DECISION})`,
      `sum(-RAND(), ${DECISION})`,
      `SUM(SEQUENCE(2,1,RAND()),A1,6,${DECISION})`,
      `SUM(IF(SORT(SEQUENCE(2,1,RAND())>0.5),TAKE(A1:A3,1),6),${DECISION})`,
    ].forEach((formula) => assert.equal(movesDecision(formula), true, formula));
  });

  it("refuses another reader, the decision not last or not whole, a second decision or no decision", () => {
    [
      `COUNTA(RAND(),${DECISION})`,
      `COUNT(RAND(),${DECISION})`,
      `AGGREGATE(9,4,RAND(),${DECISION})`,
      `SUM(RAND(),${DECISION},1)`,
      `SUM(RAND(),${DECISION}*2)`,
      `SUM(RAND(),SUM(${DECISION}))`,
      `SUM(RAND(),${DECISION})+1`,
      `ſUM(RAND(),${DECISION})`,
      `SUM(RAND(),REDUCE(1,{1},RANDBETWEEN),${DECISION})`,
    ].forEach((formula) => assert.equal(movesDecision(formula), false, formula));
    const formula = `SUM(RAND(),${DECISION})`;
    const whole = { start: 11, end: 11 + DECISION.length };
    assert.equal(drawnInPlace(formula, []), false);
    assert.equal(drawnInPlace(formula, [{ start: 11, end: 15 }]), false);
    assert.equal(drawnInPlace(formula, [whole, whole]), false);
    assert.equal(drawnInPlace("", [{ start: 0, end: 0 }]), false);
  });
});

describe("isPlainDecision", () => {
  it("permits IF deciding by RAND(), perhaps compared with a number, between grid cells or numbers", () => {
    ["IF(RAND(),A1,A3)", "if(rand()<0.5,$A$1,2)", "IF(RAND() >= 0.25,1,B1)"].forEach((text) => assert.equal(isPlainDecision(text), true, text));
  });

  it("refuses any other decider, answer, arity or call", () => {
    [
      "IF(RAND()/A2>0.5,A1,A3)",
      "IF(RANDBETWEEN(1,2)>1,A1,A3)",
      "IF(RAND()+A1>0.5,A1,A3)",
      "IF(RAND()>0.5,FALSE,A3)",
      "IF(RAND(),INDEX(A1:A3,0),A1)",
      "IF(RAND(),A1:A3,A1)",
      "IF(RAND(),XFE1,A1)",
      "IF(RAND()<0.5,A1)",
      "IF(RAND()<0.5,A1,A2,A3)",
      "SWITCH(RAND()>0.5,FALSE,A1)",
      "CHOOSE(RAND()*2,A1,A3)",
      "ıF(RAND(),A1,A3)",
    ].forEach((text) => assert.equal(isPlainDecision(text), false, text));
  });
});

describe("isReadOnce", () => {
  it("permits cells, numbers, RAND(), -RAND(), SEQUENCE of RAND() over more than one cell and IF deciding by it", () => {
    [
      "A1",
      "6",
      "RAND()",
      "-RAND()",
      "SEQUENCE(2,1,RAND())",
      "IF(SORT(SEQUENCE(2,1,RAND())>0.5),1,6)",
      "IF(SORT(SEQUENCE(2,1,RAND()))>0.5,A1)",
      "IF(SEQUENCE(1,3,RAND())<=0.5,TAKE(A1:A3,1),6)",
    ].forEach((text) => assert.equal(isReadOnce(text), true, text));
  });

  it("refuses a comparison, another draw, an erroring or one-cell table, more IF arguments or another call", () => {
    [
      "RAND()<0.5",
      "RAND(1)",
      "RANDBETWEEN(1)",
      "RANDBETWEEN(1,9)",
      "SORT(RAND())",
      "SEQUENCE(1,1,RAND())",
      "SEQUENCE(2,1,RAND()/A2)",
      "IF(SEQUENCE(2,1,RAND()/A2)>0.5,1,6)",
      "IF(SEQUENCE(2,1,RAND())>0.5,1,6,9)",
      "IF(SORT(RAND()>0.5),TAKE(A1:A3,1),6)",
      "IF(RAND()+SEQUENCE(2)>1.5,1,6)",
      "IF(SEQUENCE(2,1,RAND())+RAND()>1.5,TAKE(A1:A3,1),6)",
      "IF(SORT(SEQUENCE(2,1,RAND())>0.5),IF(RAND()>0.5,1,2),6)",
      "IF(SORT(SEQUENCE(2,1,RAND())>0.5),INDEX(A1:A3,1),6)",
      "IF(SORT(SEQUENCE(2,1,RAND())>0.5),TAKE(XFE1:XFE3,1),6)",
      "IFERROR(SORT(SEQUENCE(2,1,RAND())),INDEX(A1,1))",
      "TRUE",
      "(A1,A2)",
      "",
    ].forEach((text) => assert.equal(isReadOnce(text), false, text));
    assert.equal(isTableChoice("IF(SORT(SEQUENCE(2,1,RAND())>0.5))"), false);
  });
});

describe("a cell formula and its drawn decision after an unheld draw", () => {
  it("answers and draws as LET binding every draw in the order written in #1045's shapes", () => {
    [
      ["=SUM(IF(SORT(SEQUENCE(2,1,RAND())>0.5),1,6),IF(RAND(),A1,A3))", "=LET(c,IF(SORT(SEQUENCE(2,1,RAND())>0.5),1,6),d,RAND(),SUM(c,IF(d,A1,A3)))"],
      ["=SUM(SEQUENCE(2,1,RAND()),IF(RAND()<0.5,A1,A3))", "=LET(c,SEQUENCE(2,1,RAND()),d,RAND()<0.5,SUM(c,IF(d,A1,A3)))"],
      ["=SUM(-RAND(),IF(RAND()>0.5,A1,A3))", "=LET(c,-RAND(),d,RAND()>0.5,SUM(c,IF(d,A1,A3)))"],
    ].forEach(([formula = "", bound = ""]) => assert.deepEqual(drawn(formula), drawn(bound), formula));
  });

  it("still draws the decision first, as main does, in a fragment or outside the shapes", () => {
    [
      ["=IF(TRUE,SUM(-RAND(),IF(RAND()>0.5,A1,A3)),1)", "=LET(d,RAND()>0.5,IF(TRUE,SUM(-RAND(),IF(d,A1,A3)),1))"],
      ["=LET(x,SUM(-RAND(),IF(RAND()>0.5,A1,A3)),x)", "=LET(d,RAND()>0.5,x,SUM(-RAND(),IF(d,A1,A3)),x)"],
      ["=SUM(RAND()<0.5,IF(RAND()>0.5,A2,A3))", "=LET(d,RAND()>0.5,SUM(RAND()<0.5,IF(d,A2,A3)))"],
      ["=COUNT(IF(SEQUENCE(2,1,RAND()/A2)>0.5,1,6),IF(RAND()>0.5,A2,A3))", "=LET(d,RAND()>0.5,COUNT(IF(SEQUENCE(2,1,RAND()/A2)>0.5,1,6),IF(d,A2,A3)))"],
    ].forEach(([formula = "", decidedFirst = ""]) => assert.deepEqual(drawn(formula), drawn(decidedFirst), formula));
  });
});

describe("spansInWrittenOrder", () => {
  it("leaves the decision unheld only after a draw it does not hold", () => {
    const reader = decisionReader(["S"]);
    const kept = (formula: string): number => spansInWrittenOrder(formula, decisionSpans(formula, reader), reader).length;
    assert.equal(kept(`SUM(SEQUENCE(2,1,RAND()),${DECISION})`), 0);
    assert.equal(kept(`SUM(-RAND(),${DECISION})`), 0);
    assert.equal(kept(`SUM(A1,6,${DECISION})`), 1);
    assert.equal(kept(`SUM(-RAND(),${DECISION}*2)`), 1);
  });
});
