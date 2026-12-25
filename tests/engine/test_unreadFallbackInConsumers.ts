// An XLOOKUP that surely finds its value draws nothing in its drawing fallback wherever it stands: inside a call, a
// chosen branch or a LAMBDA's body, as it does standing alone. A lookup that misses reads its fallback as on main.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

/** RAND's answers in turn. */
const SCRIPT = [0.3, 0.8, 0.6, 0.1, 0.9];

/** What `formula` (no `=`) answers on passedReferenceSheet, RAND answering SCRIPT, and the draws that one run took. */
const measured = (formula: string): [unknown, number] => {
  const { answer: answered, draws } = withScriptedDraws(SCRIPT, () => answer(`=${formula}`));
  return [answered, draws];
};

const HIT = "XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0))";
const MISS = "XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,RAND(),0))";
const BLANK_HIT = "XLOOKUP(1,A1:A2,A1:A2,OFFSET(A11,RAND()*0,0))";
const LATER = '&"|"&RAND()';

describe("a lookup that surely finds its value, inside a call", () => {
  const cases: readonly (readonly [string, readonly [unknown, number]])[] = [
    [`ABS(${HIT})${LATER}`, ["1|0.3", 1]],
    [`ABS(${HIT}+0)${LATER}`, ["1|0.3", 1]],
    [`SUM(${HIT},RAND())`, [1.3, 1]],
    [`SUM(XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND()+RAND(),0)),RAND())`, [1.3, 1]],
    [`POWER(${HIT},${HIT})${LATER}`, ["1|0.3", 1]],
    [`ROW(${HIT})${LATER}`, ["1|0.3", 1]],
    [`ISREF(${HIT})${LATER}`, ["TRUE|0.3", 1]],
    // The outer lookup's value is calculated, so its fallback is read ahead as on main; the inner one's is not.
    [`XLOOKUP(${HIT},A1:A2,A1:A2,OFFSET(A1,RAND(),0))${LATER}`, ["1|0.8", 2]],
  ];
  cases.forEach(([formula, expected]) => {
    it(formula, () => assert.deepEqual(measured(formula), expected));
  });
});

describe("a lookup that surely finds its value, in a part evaluated on its own", () => {
  const cases: readonly (readonly [string, readonly [unknown, number]])[] = [
    [`IF(TRUE,${HIT})${LATER}`, ["1|0.3", 1]],
    [`IF(FALSE,0,${HIT})${LATER}`, ["1|0.3", 1]],
    // The decision takes the first draw (TRUE), the lookup none, the later RAND the second.
    [`IF(RAND()<0.5,${HIT},9)${LATER}`, ["1|0.8", 2]],
    [`LAMBDA(v,${HIT}+v)(1)${LATER}`, ["2|0.3", 1]],
    // A chosen branch answers the cell's value, not its reference, as on main.
    [`ISBLANK(IF(TRUE,${BLANK_HIT}))${LATER}`, ["FALSE|0.3", 1]],
  ];
  cases.forEach(([formula, expected]) => {
    it(formula, () => assert.deepEqual(measured(formula), expected));
  });
});

describe("read as on main", () => {
  const cases: readonly (readonly [string, readonly [unknown, number]])[] = [
    // A miss reads its fallback.
    [`ABS(${MISS})${LATER}`, ["1|0.8", 2]],
    [`IF(TRUE,${MISS})${LATER}`, ["1|0.8", 2]],
    [`SUM(${MISS},RAND())`, [1.8, 2]],
    // A fallback beside a range operator, and a LAMBDA's body holding its argument's value, keep main's reading ahead.
    [`ABS(XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0):A3))${LATER}`, ["1|0.8", 2]],
    [`MAP({1,2},LAMBDA(v,${HIT}+v))`, [2, 2]],
  ];
  cases.forEach(([formula, expected]) => {
    it(formula, () => assert.deepEqual(measured(formula), expected));
  });
});
