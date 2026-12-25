// A LET name bound to a call that answers a reference stands for the reference (#495): INDEX, OFFSET,
// INDIRECT, IF, CHOOSE, IFS, SWITCH and a nested LET, as a name bound to a reference written does.
// The generated check: each formula answers as the same formula with the reference written in the
// binding. Rerun with LET_REFERENCE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const GRID: (string | number)[][] = [
  [1, "txt", ""],
  [2, "", ""],
  [3, "=1/0", ""],
  [4, "TRUE", ""],
  [5, "=A1*7", ""],
];
const below = (formula: string) => valueBelow(GRID, formula);

describe("the issue's formulas", () => {
  it("read the reference a bound call answers", () => {
    assert.equal(below("=ROW(LET(x,INDEX(A1:A5,3),x))"), 3);
    assert.equal(below("=LET(x,INDEX(A1:A5,3),ROW(x))"), 3);
    assert.equal(below("=LET(rf,OFFSET(A1,2,0),ROW(rf))"), 3);
    assert.equal(below("=ROW(LET(rf,OFFSET(A1,2,0),rf))"), 3);
    assert.equal(below('=LET(x,INDIRECT("A3"),ROW(x))'), 3);
    assert.equal(below("=LET(rf,IF(TRUE,A3),ROW(rf))"), 3);
    assert.equal(below("=LET(rf,IF(TRUE,A3),SUM(rf:A5))"), 12);
    assert.equal(below("=LET(x,INDEX(A1:A5,3),SUM(x:A5))"), 12);
    assert.equal(below("=LET(x,LET(y,A3,y),ROW(x))"), 3);
    assert.equal(below("=LET(x,INDEX(A1:A5,3),ISREF(x))"), true);
    assert.equal(below("=LET(x,CHOOSE(2,A1,B4),COLUMN(x)+ROW(x))"), 6);
  });

  it("read an aggregate over the calculation as over the reference written", () => {
    assert.equal(below("=SUM(LET(x,INDEX(A1:A5,2),x>0))"), 1);
    assert.equal(below("=SUM(LET(x,OFFSET(A1,1,0,3,1),x))"), 9);
  });

  it("read the reference a choice decided by a draw answers, its condition decided once", () => {
    assert.equal(below("=LET(x,IF(RAND()<2,A3,5),ISREF(x))"), true);
    assert.equal(below("=LET(x,IF(RAND()<2,A3,5),x)"), 3);
  });

  it("read an empty cell a bound call answers as empty", () => {
    assert.equal(below('=LET(x,LET(y,C1,y),x)&"!"'), "!");
    assert.equal(below("=COUNTA(LET(x,LET(y,IF(TRUE,B2),y),x))"), 0);
    assert.equal(below('=LET(x,IF(TRUE,IF(TRUE,OFFSET(B1,1,0))),x)&""'), "");
    assert.equal(below('=LET(x,INDEX(C1:C5,2),x)&"!"'), "!");
  });
});

describe("what stays a value", () => {
  it("a call that answers a value, an error or a union", () => {
    assert.equal(below("=LET(x,IF(FALSE,A3,5),ISREF(x))"), false);
    assert.equal(below("=LET(x,INDEX(A1:A5,9),x)"), "#REF!");
    assert.equal(below("=LET(x,IF(TRUE,(A1,B1)),AREAS(x))"), 2);
  });

  it("a call whose branch holds a draw", () => {
    assert.equal(below("=LET(x,IF(TRUE,A3,RAND()),ISREF(x))"), false);
  });
});

const BINDINGS: readonly (readonly [string, string])[] = [
  ["INDEX(A1:A5,2)", "A2"],
  ["INDEX(A1:B5,3,2)", "B3"],
  ["INDEX(B1:B5,4)", "B4"],
  ["OFFSET(A1,2,0)", "A3"],
  ["OFFSET(A1,1,0,3,1)", "A2:A4"],
  ['INDIRECT("B3")', "B3"],
  ['INDIRECT("A1:A2")', "A1:A2"],
  ["IF(TRUE,A3)", "A3"],
  ["IF(A1>0,C1,A2)", "C1"],
  ["IF(TRUE,A1:A3)", "A1:A3"],
  ["CHOOSE(2,A1,B4)", "B4"],
  ["SWITCH(2,1,A1,2,B5)", "B5"],
  ["IFS(FALSE,A1,TRUE,B1)", "B1"],
  ["LET(y,A3,y)", "A3"],
  ["LET(y,INDEX(A1:A5,4),y)", "A4"],
  ["LET(y,IF(TRUE,B2),y)", "B2"],
  ["IF(TRUE,IF(TRUE,OFFSET(B1,1,0)))", "B2"],
  ["INDEX(C1:C5,2)", "C2"],
  ["CHOOSE(1,INDEX(C1:C3,3))", "C3"],
  ["LET(y,OFFSET(C1,1,0),y)", "C2"],
  ["OFFSET(C1,0,0,2,1)", "C1:C2"],
];
const CALCULATIONS = ["x", "x*2", "ROW(x)", "COLUMN(x)", "ISREF(x)", "ISBLANK(x)", "SUM(x)", "ROWS(x)", 'x&"!"', "COUNTA(x)", "ISFORMULA(x)"];
const MORE = ["SUM(x:A5)", "TYPE(x)", "N(x)", "AREAS(x)", "ISERROR(x)", "FORMULATEXT(x)", "LET(z,x,ROW(z)+N(z))"];
const WRAPS = ["=#", "=ROW(#)", "=SUM(#)", "=ISREF(#)", '=#&""', "=ROWS(#)", "=COUNTA(#)", '=IFERROR(#,"e")'];

const GENERATED_FORMULAS = 150;
const baseSeed = Number(process.env["LET_REFERENCE_SEED"] ?? Date.now() % 1_000_000);

describe(`a bound call answers as its reference written (seed ${baseSeed})`, () => {
  it("over generated bindings, calculations and the calls around them", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_FORMULAS }).forEach(() => {
      const [call, reference] = pick(random, BINDINGS);
      const calculation = pick(random, [...CALCULATIONS, ...MORE]);
      const wrap = pick(random, WRAPS);
      const formula = wrap.replace("#", `LET(x,${call},${calculation})`);
      const written = wrap.replace("#", `LET(x,${reference},${calculation})`);
      assert.deepEqual(below(formula), below(written), `seed ${baseSeed}: ${formula}`);
    });
  });
});
