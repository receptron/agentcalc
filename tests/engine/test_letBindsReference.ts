// A LET name bound to a call that answers a reference stands for the reference (#495): INDEX, OFFSET,
// INDIRECT, IF, CHOOSE, IFS, SWITCH, a nested LET, and IFERROR or IFNA answering their first argument (#771), as a
// name bound to a reference written does.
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

  it("read the reference a catcher's first argument names, where it catches nothing (#771)", () => {
    assert.equal(below("=LET(x,IFERROR(C1,5),ISBLANK(x))"), true);
    assert.equal(below("=LET(x,IFNA(C1,5),ISBLANK(x))"), true);
    assert.equal(below("=LET(x,IFERROR(A2,5),ISREF(x))"), true);
    assert.equal(below("=LET(x,IFERROR(IF(TRUE,C1,A1),5),ISBLANK(x))"), true);
    assert.equal(below("=LET(x,IFERROR(IF(RAND()<2,C1,A1),5),ISBLANK(x))"), true);
    assert.equal(below("=LET(x,IFERROR(1/0,A4),ROW(x))"), 4);
    assert.equal(below("=LET(x,IFNA(B3,5),ROW(x))"), 3);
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
    assert.equal(below("=LET(x,IFERROR(B3,5),ISREF(x))"), false);
    assert.equal(below("=LET(x,IFERROR(B3,C1),ISBLANK(x))"), true);
    assert.equal(below("=LET(x,IFERROR(A1+0,5),ISREF(x))"), false);
    assert.equal(below("=LET(x,IFNA(NA(),5),ISREF(x))"), false);
  });

  it("a catcher whose fallback, written empty, answered 0 (#771)", () => {
    assert.equal(below("=LET(x,IFERROR(B3,),x)"), 0);
    assert.equal(below("=LET(x,IFERROR(B3,),ISREF(x))"), false);
    assert.equal(below("=LET(x,IFNA(NA(),),x)"), 0);
    assert.equal(below("=SINGLE(IFERROR(INDEX(A1:A5,9),))"), 0);
    assert.equal(below("=LET(x,IFERROR(A2,),ROW(x))"), 2);
  });

  it("a catcher whose decision drew, or whose first argument writes a union, read as before (#771)", () => {
    const handed = "IF(REDUCE(1,{100},RANDBETWEEN)>50,A1,A2)";
    assert.equal(below(`=LET(x,IFERROR(${handed},5),x)+0`), below(`=LET(x,${handed},x)+0`));
    assert.equal(below(`=LET(x,IFNA(${handed},5),x)+0`), below(`=LET(x,${handed},x)+0`));
    ["LHS", "SAMPLE"].forEach((sampler) => {
      const sampled = `IF(REDUCE(1,{1},${sampler})>0.25,A1,A2)`;
      ["IFERROR", "IFNA"].forEach((catcher) => {
        assert.equal(below(`=LET(x,${catcher}(${sampled},),x)+0`), below(`=LET(x,${sampled},x)+0`), `${catcher} ${sampler}`);
        // The next draw is pinned against the catcher with a fallback written, a form this fix leaves as it was.
        const nextDraw = (fallback: string) => below(`=LET(x,${catcher}(${sampled},${fallback}),x)+RAND()`);
        assert.equal(nextDraw(""), nextDraw("5"), `${catcher} ${sampler} next draw`);
      });
    });
    const laterBinding = "IF(LET(y,LHS(1,1),LHS,1,SUM(y))>0.25,A1,A2)";
    assert.equal(below(`=LET(x,IFERROR(${laterBinding},5),x)+0`), below(`=LET(x,${laterBinding},x)+0`));
    // A first argument answering anything but references written in it is read as before (Codex round 3).
    assert.equal(below("=SINGLE(IFERROR(LET(y,,IF(ISBLANK(y),A1,B3)),5))"), 5);
    assert.equal(below("=SINGLE(IFERROR(LET(y,,IF(ISBLANK(y),A1,B3)),))"), 0);
    assert.equal(below("=OFFSET(IFNA(TAKE(B3,1),5),1,0)"), below("=OFFSET(TAKE(B3,1),1,0)"));
    assert.equal(below("=OFFSET(IFNA(DROP(B3:B4,-1),5),1,0)"), below("=OFFSET(DROP(B3:B4,-1),1,0)"));
    assert.equal(below("=OFFSET(IFNA(XLOOKUP(1,A1,B3),5),1,0)"), below("=OFFSET(XLOOKUP(1,A1,B3),1,0)"));
    assert.equal(below("=LET(x,IFERROR(INDEX(A1:A5,4),5),ISREF(x))"), below("=ISREF(IFERROR(INDEX(A1:A5,4),5))"));
    assert.equal(below("=SINGLE(IFERROR(IFERROR(B3,LET(y,,IF(ISBLANK(y),A1,B3))),5))"), 5);
    assert.equal(below("=SINGLE(IFERROR(IFERROR(B3,LET(y,,IF(ISBLANK(y),A1,B3))),))"), 0);
    assert.equal(below("=OFFSET(IFNA(IFERROR(B3,TAKE(B3,1)),5),1,0)"), below("=OFFSET(TAKE(B3,1),1,0)"));
    assert.equal(below("=XLOOKUP(9,A1,IFNA(IFERROR(B3,(A1,A2)),5),42)"), below("=XLOOKUP(9,A1,(A1,A2),42)"));
    assert.equal(below("=XLOOKUP(9,IFNA(IFERROR(B3,(A1,A2)),5),A1,42)"), below("=XLOOKUP(9,(A1,A2),A1,42)"));
    assert.equal(below("=SINGLE(IFERROR (A2,5))"), "#NAME?");
    assert.equal(below("=SINGLE(IFNA(IF (TRUE,A2,A1),5))"), "#NAME?");
    assert.equal(below("=XLOOKUP(9,A1,IFNA((A1,A2),5),42)"), below("=XLOOKUP(9,A1,(A1,A2),42)"));
    assert.equal(below("=XLOOKUP(1,IFNA((A1,A2),5),A1,42)"), below("=XLOOKUP(1,(A1,A2),A1,42)"));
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
  ["IFERROR(A2,5)", "A2"],
  ["IFNA(C2,5)", "C2"],
  ["IFERROR(IF(TRUE,B4,A1),5)", "B4"],
  ["IFERROR(B3,B2)", "B2"],
  ["IFNA(B3,0)", "B3"],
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

const CAUGHT_NOTHING = ["A2", "B1", "B2", "B4", "B5", "C1", "IF(TRUE,C1,A1)", "CHOOSE(2,A1,B4)", "IFS(FALSE,A1,TRUE,B4)", "SWITCH(2,1,A1,2,C2)"];
const CATCHERS = ["IFERROR", "IFNA"];
const FALLBACKS = ["5", "A1", "C2", '""', "NA()", ""];
// A catcher written beside ':' is read by the range operator's own rule (#712), so only the bound form is drawn here.
const REFERENCE_READERS = ["ROW(#)", "COLUMN(#)", "ISREF(#)", "ISBLANK(#)", 'CELL("address",#)', "OFFSET(#,0,0)", "AREAS(#)"];
const BOUND_READERS = ["LET(x,#,ROW(x))", "LET(x,#,ISBLANK(x))", "LET(x,#,ISREF(x))", 'LET(x,#,x&"!")', "LET(x,#,SUM(x:A5))"];

describe(`a catcher answering its first argument answers that argument's reference (#771, seed ${baseSeed})`, () => {
  it("over generated arguments, fallbacks and readers, inline and bound", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_FORMULAS }).forEach(() => {
      const first = pick(random, CAUGHT_NOTHING);
      const catcher = `${pick(random, CATCHERS)}(${first},${pick(random, FALLBACKS)})`;
      const reader = pick(random, [...REFERENCE_READERS, ...BOUND_READERS]);
      const formula = `=${reader.replace("#", catcher)}`;
      assert.deepEqual(below(formula), below(`=${reader.replace("#", first)}`), `seed ${baseSeed}: ${formula}`);
    });
  });
});
