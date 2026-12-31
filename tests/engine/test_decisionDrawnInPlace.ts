// Where drawn decisions after an unheld draw may be left unheld and drawn once in their place (heldDecisions.ts): the
// forms permitted, and near misses of each that keep the holds. The rule rejects some safe formulas on purpose.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { drawnInPlace, drawsScalarOnly, isPlainDecision, isReadOnce, isTableDraw } from "../../src/engine/decisionDrawnInPlace.ts";

const DECISION = "IF(RAND()<0.5,A1,B1)";

/** `drawnInPlace` with `DECISION` the one decision moved, found where it is written in `formula`. */
const movesDecision = (formula: string): boolean => {
  const start = formula.indexOf(DECISION);
  return drawnInPlace(formula, [{ start, end: start + DECISION.length }]);
};

describe("drawsScalarOnly", () => {
  it("permits RAND and RANDBETWEEN calls among grid cells, numbers, logicals, operators and brackets", () => {
    ["RAND()<0.5", "RANDBETWEEN(1,6)", "rand()*2+A1", "(RAND()+$B$2)/3>=0.5", "RANDBETWEEN(A1,10+RAND())>3", "RAND()>0.5=TRUE", "RAND()*50%"].forEach(
      (decider) => assert.equal(drawsScalarOnly(decider), true, decider),
    );
  });

  it("refuses a table, a union, a name, a sheet, text, an off-grid cell, a non-ASCII spelling or any other call", () => {
    [
      "SORT(RAND())>0.5",
      "RANDARRAY(1)<0.5",
      "RAND()+SEQUENCE(2)>1",
      "A1:A3<RAND()",
      "{1;2}<RAND()",
      "RANDBETWEEN((A1,A3),3)",
      "RANDBETWEEN(((A1,A3)),3)",
      "Sheet2!A1<RAND()",
      "myName<RAND()",
      'RAND()&"x"',
      "RAND()+XFE1",
      "RAND()+A0",
      "RAND()+A1048577",
      "ſUM(RAND())>0",
      "LET(x,RAND(),x)<0.5",
      "",
    ].forEach((decider) => assert.equal(drawsScalarOnly(decider), false, decider));
  });
});

describe("isPlainDecision", () => {
  it("permits IF, IFS, CHOOSE and SWITCH deciding first by a draw of one value between plain values", () => {
    [
      "IF(RAND()<0.5,A1,B1)",
      "if(RAND(),A1,A3)",
      "IFS(RAND()>0.5,A1,TRUE,A3)",
      "CHOOSE(RANDBETWEEN(1,2),A1,A3)",
      "SWITCH(RANDBETWEEN(1,2),1,A1,A3)",
      "IF(RAND()<0.5,1)",
    ].forEach((text) => assert.equal(isPlainDecision(text), true, text));
  });

  it("refuses a computed or range answer, a drawing answer, a table decider or another call", () => {
    [
      "IF(RAND(),INDEX(A1:A3,0),A1)",
      "IF(RAND(),OFFSET(A1,0,0,3),A1)",
      "IF(RAND(),A1:A3,A1)",
      "IF(RAND(),A1,RAND())",
      "IFS(RAND()>0.5,A1,RAND()>0.2,A3)",
      "IF(SORT(RAND()<0.5),A1,B1)",
      "IFERROR(RAND(),A1)",
      "IF(RAND()<0.5,A1,B1)*2",
      "ıF(RAND()<0.5,A1,B1)",
      "IF(RAND()<0.5)",
    ].forEach((text) => assert.equal(isPlainDecision(text), false, text));
  });
});

describe("isReadOnce and isTableDraw", () => {
  it("permits plain values, draws of one value, SEQUENCE tables of more than one cell and IF deciding by them", () => {
    [
      "A1",
      "-RAND()*2",
      "RANDBETWEEN(1,10+RAND())",
      "SEQUENCE(2,1,RAND())",
      "SORT(SEQUENCE(1,3,RANDBETWEEN(1,6)))",
      "IF(SORT(SEQUENCE(2,1,RAND())>0.5),1,6)",
      "IF(SORT(SEQUENCE(2,1,RAND()))>0.5,A1,6)",
      "IF(SEQUENCE(2,2,RAND())<=0.5,TAKE(A1:A3,1),6)",
      "IF(SORT(SEQUENCE(2,1,RAND())>0.5),TAKE($A$1:A3,2))",
    ].forEach((text) => assert.equal(isReadOnce(text), true, text));
    assert.equal(isTableDraw("SORT(SORT(SEQUENCE(2,1,RAND())))"), true);
  });

  it("refuses a one-cell table, a table a draw is added to, a drawing or computed answer, a union or another call", () => {
    [
      "SORT(RAND())",
      "SEQUENCE(1,1,RAND())",
      "SEQUENCE(2)",
      "SEQUENCE(2,1,SORT(RAND()))",
      "RANDARRAY(2,1)",
      "IF(SORT(RAND())>0.5,1,6)",
      "IF(SORT(RAND()>0.5),TAKE(A1:A3,1),6)",
      "IF(RAND()+SEQUENCE(2)>1.5,1,6)",
      "IF(SEQUENCE(2,1,RAND())+RAND()>1.5,TAKE(A1:A3,1),6)",
      "IF(SORT(SEQUENCE(2,1,RAND())>0.5),IF(RAND()>0.5,1,2),6)",
      "IF(SORT(SEQUENCE(2,1,RAND())>0.5),INDEX(A1:A3,1),6)",
      "IF(SORT(SEQUENCE(2,1,RAND())>0.5),A1:A1,6)",
      "IF(SORT(SEQUENCE(2,1,RAND())>0.5),TAKE(XFE1:XFE3,1),6)",
      "IFERROR(SEQUENCE(2,1,RAND()),A1:A1)",
      "IFERROR(SORT(RAND()),1)",
      "(A1,A2)",
      "NOW()",
      "REDUCE(1,{1},RANDBETWEEN)",
      "ſORT(SEQUENCE(2,1,RAND()))",
      "ıF(A1,1,2)",
    ].forEach((text) => assert.equal(isReadOnce(text), false, text));
  });
});

describe("drawnInPlace", () => {
  it("permits each decision a whole argument of SUM or a like reader, every other argument read once", () => {
    ["SUM", "COUNT", "COUNTA", "MAX", "MIN", "AVERAGE", "PRODUCT", "sum"].forEach((name) =>
      assert.equal(movesDecision(`${name}(SEQUENCE(2,1,RAND()),${DECISION})`), true, name),
    );
    assert.equal(movesDecision(`SUM(RAND(), ${DECISION} ,1)`), true);
    const two = `SUM(RAND(),${DECISION},IF(RAND()>0.3,A3,A1))`;
    const second = two.lastIndexOf("IF(");
    assert.equal(
      drawnInPlace(two, [
        { start: 11, end: 11 + DECISION.length },
        { start: second, end: two.length - 1 },
      ]),
      true,
    );
  });

  it("refuses another reader, a decision inside an argument, an argument read again or a decision not moved", () => {
    [
      `AGGREGATE(9,4,RAND(),${DECISION})`,
      `ERROR.TYPE(SUM(RAND(),${DECISION}))`,
      `SUM(RAND(),${DECISION}*2)`,
      `SUM(RAND(),-${DECISION})`,
      `SUM(RAND(),SUM(${DECISION}))`,
      `SUM(RAND(),${DECISION})+1`,
      `ſUM(RAND(),${DECISION})`,
      `SUM(RAND(),REDUCE(1,{1},RANDBETWEEN),${DECISION})`,
      `SUM(IF(SORT(RAND()>0.5),TAKE(A1:A3,1),6),${DECISION})`,
      `SUM(RAND(),${DECISION},IF(RAND()>0.3,A3,A1))`,
    ].forEach((formula) => assert.equal(movesDecision(formula), false, formula));
    assert.equal(drawnInPlace(`SUM(RAND(),${DECISION})`, []), false);
    assert.equal(drawnInPlace(`SUM(RAND(),${DECISION})`, [{ start: 11, end: 15 }]), false);
    assert.equal(drawnInPlace("", [{ start: 0, end: 0 }]), false);
  });
});
