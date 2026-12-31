// A choice decided by a draw is held, its decider drawn ahead of the formula; a direct draw read before it is held
// with it, and one decided by a draw of one value is left unheld after any other draw, so every draw is taken in the
// order written, as LET binding them in that order.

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
      ["SUM(RAND(),ISBLANK(IF(RANDBETWEEN(1,100)>50,A11,A1)))", "LET(r,RAND(),d,RANDBETWEEN(1,100)>50,SUM(r,ISBLANK(IF(d,A11,A1))))"],
      ["LET(x,SUM(RAND(),IF(RANDBETWEEN(1,100)>50,A1,A2)),x)", "LET(x,LET(r,RAND(),d,RANDBETWEEN(1,100)>50,SUM(r,IF(d,A1,A2))),x)"],
      ["SUM(RANDARRAY(2),IF(RAND()<0.5,A1,A2))", "LET(r,RANDARRAY(2),d,RAND()<0.5,SUM(r,IF(d,A1,A2)))"],
    ].forEach(([formula = "", bound = ""]) => assert.deepEqual(measured(formula), measured(bound), formula));
  });

  it("keeps a blank pick after a direct draw", () => {
    assert.deepEqual(measured(`SUM(RANDBETWEEN(1,1),LEN(IF(RANDBETWEEN(1,1),A11,A1)&"!"))`), [2, 2]);
    // The joined text is one value written as an argument, as `IF(TRUE,A11,A1)&"!"` is: #VALUE!, not a skipped cell.
    assert.deepEqual(measured(`SUM(RANDBETWEEN(1,1),IF(RANDBETWEEN(1,1),A11,A1)&"!")`), ["#VALUE!", 2]);
  });

  it("keeps an aggregate's reading of a scalar written as an expression", () => {
    assert.deepEqual(answer(`=SUM(RAND()&"x",IF(RAND()<2,A1,A2))`), "#VALUE!");
    assert.deepEqual(answer("=SUM(RAND()>-1,IF(RAND()<2,A1,A2))"), 2);
  });

  it("keeps main's order where a sampler is handed by name or bound past a later LET name", () => {
    ["REDUCE(1,{1},LHS)", "LET(x,LHS(1,3),LHS,1,SUM(x))"].forEach((sampled) =>
      assert.deepEqual(measured(`SUM(RAND(),${sampled}*0,IF(RAND()<0.5,A1,A2))`), measured(`LET(d,RAND()<0.5,SUM(RAND(),${sampled}*0,IF(d,A1,A2)))`), sampled),
    );
  });

  it("draws a decision of one drawn value in its place after a draw that is not held, as LET in the order written", () => {
    [
      ["SUM(RAND(),IF(RAND()<0.5,A1,B1),RANDBETWEEN(1,9))", "LET(r,RAND(),d,RAND()<0.5,SUM(r,IF(d,A1,B1),RANDBETWEEN(1,9)))"],
      ["SUM(-RAND(),IF(RAND()<0.5,A1,B1))", "LET(n,-RAND(),d,RAND()<0.5,SUM(n,IF(d,A1,B1)))"],
      ["SUM(RANDBETWEEN(1,10+RAND()),IF(RAND()<0.5,A1,B1))", "LET(x,RANDBETWEEN(1,10+RAND()),d,RAND()<0.5,SUM(x,IF(d,A1,B1)))"],
      ["SUM(IF(SORT(SEQUENCE(2,1,RAND()))>0.5,1,6),IF(RAND()>0.5,A1,A3))", "LET(c,IF(SORT(SEQUENCE(2,1,RAND()))>0.5,1,6),d,RAND()>0.5,SUM(c,IF(d,A1,A3)))"],
      [
        "SUM(IF(SEQUENCE(1,2,RAND())>0.5,A1,6),IF(RAND()>0.5,A1,A3),RAND())",
        "LET(c,IF(SEQUENCE(1,2,RAND())>0.5,A1,6),d,RAND()>0.5,r,RAND(),SUM(c,IF(d,A1,A3),r))",
      ],
      ["SUM(SEQUENCE(2,1,RAND()),IF(RAND()<0.5,A1,A2))", "LET(s,SEQUENCE(2,1,RAND()),d,RAND()<0.5,SUM(s,IF(d,A1,A2)))"],
      [
        "SUM(IF(SORT(SEQUENCE(2,1,RAND())>0.5),1,6),CHOOSE(RANDBETWEEN(1,2),A1,A2))",
        "LET(c,IF(SORT(SEQUENCE(2,1,RAND())>0.5),1,6),d,RANDBETWEEN(1,2),SUM(c,CHOOSE(d,A1,A2)))",
      ],
    ].forEach(([formula = "", bound = ""]) => assert.deepEqual(measured(formula), measured(bound), formula));
  });

  it("takes no draw a call failing first leaves unread", () => {
    assert.deepEqual(measured("SUM(IFERROR(LEFT(NA(),RAND()),0),IF(RAND()<0.5,A1,A2))"), [1, 1]);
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

  it("holds the direct draw read first with them, through the first argument of a call reading it first", () => {
    assert.deepEqual(held("SUM(RAND(),IF(RAND()<0.5,A1,B1))"), ["RAND()", "IF(RAND()<0.5,A1,B1)"]);
    assert.deepEqual(held("-ABS(RANDBETWEEN(1,9))+IF(RAND()<0.5,A1,B1)"), ["RANDBETWEEN(1,9)", "IF(RAND()<0.5,A1,B1)"]);
    assert.deepEqual(held("SUM( (RANDARRAY(2)) ,IF(RAND()<0.5,A1,B1))"), ["RANDARRAY(2)", "IF(RAND()<0.5,A1,B1)"]);
    ["PRODUCT", "MAX", "MIN", "AVERAGE"].forEach((reader) =>
      assert.deepEqual(held(`${reader}(RAND(),IF(RAND()<0.5,A1,B1))`), ["RAND()", "IF(RAND()<0.5,A1,B1)"], reader),
    );
    assert.deepEqual(held("SUM(MAX(ABS(RAND())),IF(RAND()<0.5,A1,B1))"), ["RAND()", "IF(RAND()<0.5,A1,B1)"]);
  });

  it("holds no direct draw where a value held ahead is read, an earlier pass having drawn first", () => {
    const formula = "SUM(RAND(),IF(RAND()+IF(LET.VALUE(1),A1,A2)>5,B1,B2))";
    assert.deepEqual(held(formula), [formula.slice("SUM(RAND(),".length, -1)]);
  });

  it("holds no direct draw where a sampler is named in a choice's arm", () => {
    const formula = "SUM(RAND(),IF(RAND()<0.5,A1,REDUCE(1,{1},LHS)))";
    assert.equal(held(formula).includes("RAND()"), false);
  });

  it("holds no direct draw without a decision", () => {
    assert.deepEqual(held("SUM(RAND(),IF(TRUE,A1,A2))"), []);
  });
});

describe("decisionSpans after a draw it does not hold", () => {
  it("holds no decision of one drawn value, a whole argument of SUM, beside arguments read once after a draw it does not hold", () => {
    [
      "SUM(RAND(),IF(RAND()<0.5,A1,B1),RANDBETWEEN(1,9))",
      "SUM(-RAND(),IF(RAND()<0.5,A1,B1))",
      "SUM(RANDBETWEEN(1,10+RAND()),IF(RAND()<0.5,A1,B1))",
      "SUM(SEQUENCE(2,1,RAND()),IF(RAND()<0.5,A1,A2))",
      "SUM(IF(SORT(SEQUENCE(2,1,RAND())>0.5),TAKE(A1:A3,1),6),IF(RAND(),A1,A3))",
    ].forEach((formula) => assert.deepEqual(held(formula), [], formula));
  });

  it("holds the decision alone as before where another argument may be read again or otherwise than LET reads it", () => {
    [
      "SUM(RAND(),REDUCE(1,{1},RANDBETWEEN),IF(RAND()<0.5,A1,B1))",
      "SUM(RAND(),ROWS(SAMPLE(A1:A3,2)),IF(RAND()<0.5,A1,B1))",
      "SUM(RAND(),FOO(1),IF(RAND()<0.5,A1,B1))",
      "SUM(RAND(),NOW(),IF(RAND()<0.5,A1,B1))",
      "SUM(RAND(),IF(FALSE,RAND(),1),IF(RAND()<0.5,A1,B1))",
      "SUM(RAND(),MAKEARRAY(2,2,LAMBDA(r,c,RAND())),IF(RAND()<0.5,A1,B1))",
      "SUM(RAND(),LET(x,RAND(),x),IF(RAND()<0.5,A1,B1))",
      "SUM(RAND(),RANDARRAY(IF(RAND()<0.5,1,2)),IF(RAND()<0.5,A1,B1))",
      "SUM(IFERROR(LEFT(NA(),RAND()),0),IF(RAND()<0.5,A1,B1))",
      "SUM(RANDBETWEEN(1,ROWS(LHS(1,3))),IF(RAND()<0.5,A1,B1))",
      `SUM(RAND()&"x",IF(RAND()<0.5,A1,B1))`,
      "SUM(RAND(),REDUCE(1,{1},LHS)*0,IF(RAND()<0.5,A1,B1))",
      "SUM(RAND(),LET(x,LHS(1,3),LHS,1,SUM(x))*0,IF(RAND()<0.5,A1,B1))",
      "SUM(RANDBETWEEN(1,100+0*REDUCE(1,{1},LHS)),IF(RAND()<0.5,A1,B1))",
      "SUM(RAND(),(A1,A2),IF(RAND()<0.5,A1,B1))",
      "SUM(RAND(),(OFFSET(A1,0,0),A2),IF(RAND()<0.5,A1,B1))",
      "SUM(RAND(),ROWS(LHS(1,3,7)),IF(RAND()<0.5,A1,B1))",
      "SUM(RAND(),RANDARRAY(1,1),IF(RAND()<0.5,A1,B1))",
      // A one-cell table a choice hands on, or a drawing answer, is read again beside a draw left unheld.
      "SUM(IF(SORT(RAND()>0.5),TAKE(A1:A3,1),6),IF(RAND()<0.5,A1,B1))",
      "SUM(IFERROR(SORT(RAND()),INDEX(A1,1)),IF(RAND()<0.5,A1,B1))",
      "SUM(IF(SORT(SEQUENCE(2,1,RAND())>0.5),IF(RAND()>0.5,1,2),6),IF(RAND()<0.5,A1,B1))",
      "SUM(IFERROR(SORT(SEQUENCE(2,1,RAND())),INDEX(A1,1)),IF(RAND()<0.5,A1,B1))",
      "SUM(IF(RAND()+SEQUENCE(2)>1.5,1,6),IF(RAND()<0.5,A1,B1))",
      "SUM(IF(SORT(RAND())>0.5,1,6),IF(RAND()<0.5,A1,B1))",
      "SUM(IF(SEQUENCE(2,1,RAND())+RAND()>1.5,TAKE(A1:A3,1),6),IF(RAND()<0.5,A1,B1))",
      "SUM(IFERROR(SEQUENCE(2,1,RAND()),A1:A1),IF(RAND()<0.5,A1,B1))",
      "COUNT(-RAND(),ıF(A1,1,2),IF(RAND()<0.5,A1,B1))",
      "COUNT(-RAND(),ſORT(RAND()),IF(RAND()<0.5,A1,B1))",
    ].forEach((formula) => assert.deepEqual(held(formula), ["IF(RAND()<0.5,A1,B1)"], formula));
  });
});

describe("decisionSpans after a draw it does not hold, beside a decision not plain", () => {
  it("holds a decision answering a computed reference, or deciding by a union or an off-grid cell, as on main", () => {
    [
      "COUNT(-RAND(),IF(RAND(),INDEX(A1:A3,0),A1))",
      "COUNT(-RAND(),IF(RAND(),OFFSET(A1,0,0,3),A1))",
      "SUM(-RAND(),IF(RANDBETWEEN((A1,A3),3),A1,A3))",
      "SUM(-RAND(),IF(RAND()+XFE1,A1,A3))",
    ].forEach((formula) => assert.deepEqual(held(formula), [formula.slice(formula.lastIndexOf("IF("), -1)], formula));
  });

  it("holds the decisions alone as before where one after a draw it does not hold is not a whole argument of SUM or a like reader", () => {
    // Another reader may calculate the decision again, so it stays held, drawn before the draw written ahead of it.
    ["LEFT(RAND(),1)+IF(RAND()<0.5,A1,B1)", "ABS(RAND(),1)+IF(RAND()<0.5,A1,B1)", "RAND(1)+IF(RAND()<0.5,A1,B1)"].forEach((formula) =>
      assert.deepEqual(held(formula), ["IF(RAND()<0.5,A1,B1)"], formula),
    );
    assert.deepEqual(held("SUM(RAND(),IF(RAND()+IF(RAND()<0.5,A1,A2)<2,B1,B2))"), ["IF(RAND()<0.5,A1,A2)"]);
  });

  it("holds every decision as before where one is held ahead of the first draw it does not hold", () => {
    // An evaluator pass reading the held value scans the formula again; holding all keeps both scans alike.
    assert.deepEqual(held("SUM(IF(RAND()<0.5,A1,B1),SEQUENCE(2,1,RAND()),IF(RAND()<0.5,A2,B2))"), ["IF(RAND()<0.5,A1,B1)", "IF(RAND()<0.5,A2,B2)"]);
    assert.deepEqual(held("SUM(IF(RAND()<0.5,A1,A3),-RAND(),IF(RAND()>0.5,A1,A3))"), ["IF(RAND()<0.5,A1,A3)", "IF(RAND()>0.5,A1,A3)"]);
  });

  it("holds every decision as before where one after a draw it does not hold may decide by a table", () => {
    // Unheld, a choice deciding by a table is taken element by element and may be decided again.
    assert.deepEqual(held("SUM(SEQUENCE(2,1,RAND()),IF(SORT(RAND()<0.5),A1,B1))"), ["IF(SORT(RAND()<0.5),A1,B1)"]);
    assert.deepEqual(held("SUM(SEQUENCE(2,1,RAND()),IF(RAND()<0.5,A1,B1),IF(SORT(RAND()<0.5),A2,B2))"), ["IF(RAND()<0.5,A1,B1)", "IF(SORT(RAND()<0.5),A2,B2)"]);
  });
});
