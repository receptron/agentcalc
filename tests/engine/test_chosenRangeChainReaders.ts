// Which readers read a chosen range chain as its range, and which arguments name a function answering anew
// (src/engine/chosenRangeChainReaders.ts).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CALLS_BACK } from "../../src/engine/callingBack.ts";
import {
  callsBack,
  rangeOperatorsBesideCalls,
  readsChosenRangeChains,
  writesDrawingName,
  writesOnlyPlainNames,
} from "../../src/engine/chosenRangeChainReaders.ts";

describe("readsChosenRangeChains", () => {
  it("permits the plain aggregates and AND, OR, XOR, in any case", () => {
    ["SUM", "AVERAGE", "MIN", "MAX", "COUNT", "AND", "OR", "XOR", "sum", "Xor"].forEach((name) => assert.equal(readsChosenRangeChains(name), true, name));
  });

  it("refuses every other reader, a delegating or ordering one included", () => {
    ["SUBTOTAL", "AGGREGATE", "LARGE", "SMALL", "AVERAGEA", "MINA", "SUMIF", "COUNTIF", "COUNTA", "ABS", "PRODUCT", "", "SUM2", "_xlfn.SUM"].forEach((name) =>
      assert.equal(readsChosenRangeChains(name), false, name),
    );
  });
});

describe("writesDrawingName", () => {
  it("finds a drawing, sampling or clock name called, handed by name or bound", () => {
    [
      "IF(RAND()<0.5,A1:A3,1)",
      "IF(REDUCE(1,{100},RANDBETWEEN)<50,A1,1)",
      "IF(REDUCE(1,{1},LHS)>0.42,A1,1)",
      "IF(LET(x,LHS(1,1),LHS,1,SUM(x))>0.3,A1,1)",
      "IF(NOW()>0,A1,1)",
      "IF(today()>0,A1,1)",
      "CHOOSE(1,A1,RANDARRAY(2))",
      "IF(SAMPLE(A1:A3,1)>0,A1,1)",
      "IF(RANDOM.DRAW(1,2,3)>0,A1,1)",
    ].forEach((text) => assert.equal(writesDrawingName(text), true, text));
  });

  it("finds none in a text without one, or with one only inside a literal", () => {
    ["IF(TRUE,A1:IFERROR(A3,A3),1)", 'IF(A1="RAND",A1,1)', "IF(RANDOMIZE>0,A1,1)", "IF(SUMRAND(1),A1,1)", "", "LHS2"].forEach((text) =>
      assert.equal(writesDrawingName(text), false, text),
    );
  });
});

describe("writesOnlyPlainNames", () => {
  const BUILT_INS = ["IF", "IFERROR", "LET", "SUM", "REDUCE", "CHOOSE", "LAMBDA", "TRUE", "FALSE"];
  const names = {
    isBuiltIn: (name: string): boolean => BUILT_INS.includes(name),
    isFunction: (name: string): boolean => [...BUILT_INS, "TICK", "ABC1"].includes(name),
  };

  it("permits built-in calls, cells, sheets, numbers, logicals and names a LET or LAMBDA binds that no function answers to", () => {
    [
      "IF(TRUE,A1:IFERROR(A3,A3),1)",
      "IF(A1=1,S!A1:IFERROR(S!A3,S!A3),1)",
      "CHOOSE(1,A1:LET(x,A3,y,x,y),FALSE)",
      "IF(SUM(A1:A3)>0.5,A1,1)",
      'IF(A1="TICK",A1,1)',
      "IF(REDUCE(0,{1},LAMBDA(a,b,a+b))>0,A1,1)",
      "",
    ].forEach((text) => assert.equal(writesOnlyPlainNames(text, names), true, text));
  });

  it("refuses a function handed by name, cell-shaped or bound by a later LET name, a workbook call, a defined name, a LET name used outside its call, an off-grid cell-shaped name, `$` or a quoted sheet name", () => {
    [
      "IF(REDUCE(1,{1},TICK)=1,A1,1)",
      "IF(TICK(1)=1,A1,1)",
      "IF(Rate>0,A1,1)",
      "IF(LET(x,1,x)+x>0,A1,1)",
      "IF(ABCD1>0,A1,1)",
      "IF(REDUCE(1,{1},ABC1)=1,A1,1)",
      "IF(LET(x,REDUCE(1,{1},TICK),TICK,1,x)=2,A1,1)",
      "IF(REDUCE(0,{1},SUM)>0,A1,1)",
      "IF(TRUE,A1:LET(a,A$3,a),1)",
      "IF(TRUE,A1:LET(a,$A$3,a),1)",
      "IF(TRUE,A1:LET(_,'S'!A3,_),1)",
      "IF(TRUE,A1:IFERROR($A3,$A3),1)",
      "IF(XFE1<1,A1,1)",
      "IF(A1048577<1,A1,1)",
    ].forEach((text) => assert.equal(writesOnlyPlainNames(text, names), false, text));
  });
});

describe("rangeOperatorsBesideCalls", () => {
  it("counts each range operator with a call on either side", () => {
    [
      ["SUM(IF(TRUE,A1:IFERROR(A3,A3),1))", 1],
      ["SUM(IFERROR(A3,A3):A1)", 1],
      ["SUM(LET(y,1,IFERROR(A1,A1):IFNA(A3,A3)))", 1],
      ["SUM(S!A1:IFERROR(S!A3,S!A3), A1:A3)", 1],
      ["COUNT(IF(TRUE,A1:IFERROR(A3,A3),1),A1 : LET(x,A3,x))", 2],
      ["SUM(A1:INDEX(A:A,3),IF(TRUE,A1:IFERROR(A3,A3),1))", 2],
    ].forEach(([text, count]) => assert.equal(rangeOperatorsBesideCalls(String(text)), count, String(text)));
  });

  it("counts no plain range, literal or empty text", () => {
    ["SUM(A1:A3)", "SUM(A:A,1:1)", 'CONCAT("A1:IFERROR(A3,A3)")', "", "IF(TRUE,1,0)"].forEach((text) => assert.equal(rangeOperatorsBesideCalls(text), 0, text));
  });
});

describe("callsBack", () => {
  it("finds LAMBDA and each helper that calls back, called", () => {
    ["MAP({1},LAMBDA(x,x))", "LAMBDA(x,x)(1)", "REDUCE(0,A1:A3,LAMBDA(a,b,a+b))", "byrow (A1:B2, F)", 'DERIV.TEXT("x^2","x",1)'].forEach((text) =>
      assert.equal(callsBack(text), true, text),
    );
  });

  it("finds each helper called on its own, every one named here", () => {
    const helpers = [
      "LAMBDA",
      "MAP",
      "REDUCE",
      "SCAN",
      "BYROW",
      "BYCOL",
      "MAKEARRAY",
      "RESAMPLE",
      "GROUPBY",
      "PIVOTBY",
      "ROLLING",
      "BOOTSTRAP.CI",
      "CURVEFIT",
      "EXPANDING",
      "ROLLING2",
      "PERMUTATION.TEST",
      "DERIV.TEXT",
      "INTEG.TEXT",
      "TAYLOR",
      "ODE.SOLVE",
      "ODE.BVP",
      "INTEGRATE",
      "INTEGRATE2",
      "ROOT",
      "DERIVATIVE",
      "MINIMIZE",
      "MAXIMIZE",
      "MINIMIZE.SCALAR",
      "MAXIMIZE.SCALAR",
      "SOLVE.SYSTEM",
      "NSUM",
      "NPRODUCT",
      "INVLAPLACE",
    ];
    assert.deepEqual([...CALLS_BACK].sort(), [...helpers].sort());
    helpers.forEach((name) => assert.equal(callsBack(`${name}(1)`), true, name));
  });

  it("finds none in a literal, a name not called, or a plain formula", () => {
    ['CONCAT("MAP(1)")', "SUM(MAP1)", "SUM(IF(TRUE,A1:IFERROR(A3,A3),1))", "LET(x,A3,x)", ""].forEach((text) => assert.equal(callsBack(text), false, text));
  });
});
