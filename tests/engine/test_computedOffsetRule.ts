import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isPermittedContext, mayResolveComputedOffset } from "../../src/engine/computedOffsetRule.ts";

// Past Excel's limit on nested calls, which the tree also keeps to.
const DEEP_NESTING = 3000;

describe("mayResolveComputedOffset", () => {
  it("permits choosing, logical and reference calls deciding by written values over cells", () => {
    [
      "OFFSET(IF(TRUE,A3),0,0)",
      "OFFSET(CHOOSE(1,A3),0,0)",
      "OFFSET(INDEX(A1:A4,IF(TRUE,2)),0,0)",
      "OFFSET(OFFSET(IF(TRUE,A1),1,0),1,0)",
      "OFFSET(INDEX((A1:A2,A3:A4),1,1,IF(1<0.5,1,2)),0,0)",
      "OFFSET(IF(NOT(FALSE),$A2,A$3),0,0,2,1)",
      "OFFSET(IFS(FALSE,A1,AND(TRUE,1<2),A2),0,0)",
      "OFFSET(SWITCH(2,1,A1,2,A2,A3),IF(TRUE,1),0)",
      "OFFSET(IF(TRUE,LOG10),0,0)",
      "OFFSET(INDEX(A1:A4,IF(1<=2,CHOOSE(2,1,2))),0,0)",
      "OFFSET(IF(1<>2,a1:b2),0,0)",
    ].forEach((text) => assert.equal(mayResolveComputedOffset(text), true, text));
  });

  it("refuses a cell or name it decides by; a value, comparison, chosen union or named range it answers", () => {
    [
      "OFFSET(IF(C1,A1,A2),1,0)",
      "OFFSET(IF(A1>0,A1,A2),0,0)",
      "OFFSET(INDEX(A1:A4,IF(TRUE,B1)),1,0)",
      "OFFSET(OFFSET(IF(TRUE,A1),B1,0),1,0)",
      "OFFSET(IF(TRUE,A1),B1,0)",
      "OFFSET(CHOOSE(B1,A1,A2),0,0)",
      "OFFSET(LET(n,2,INDEX(A1:A4,n)),0,0)",
      "OFFSET(SWITCH(B1,1,A1,A2),0,0)",
      "OFFSET(IF(NOT(B1),A1,A2),0,0)",
      "OFFSET(IF(LOG10,A1,A2),0,0)",
      "OFFSET(LET(x,C1>0,A1),0,0)",
      "OFFSET(LET(x,IF(TRUE,C1>0),A1),0,0)",
      "OFFSET(IF(TRUE,C1>0),0,0)",
      "OFFSET(IF(TRUE,1),0,0)",
      "OFFSET(IF(TRUE,(A1,A2>0)),0,0)",
      "OFFSET(LET(x,IF(TRUE,(C1,B1)),A1),0,0)",
      "OFFSET(LET(x,C1:foo,A1),0,0)",
      "OFFSET(LET(x,C1:$B,A1),0,0)",
      "OFFSET(IF(1$A$13,A1,A1),0,0)",
      "OFFSET(IF(1A13,A1,A1),0,0)",
      "OFFSET(IF(.A13,A1,A1),0,0)",
    ].forEach((text) => assert.equal(mayResolveComputedOffset(text), false, text));
  });

  it("refuses a draw, a sampler or chart, a catcher, any other call, a sheet, text, an array or arithmetic", () => {
    [
      "OFFSET(IF(RAND()>0.5,A1,A2),0,0)",
      "OFFSET(IF(TRUE,A1),SUM(REDUCE(1,A1,LHS)),0)",
      "OFFSET(IF(TRUE,A1),SUM(SAMPLE(A1:A2,1)),0)",
      "OFFSET(IF(TRUE,A1),SPARKLINE(A1:A2),0)",
      "OFFSET(IFERROR(A1,A2),0,0)",
      'OFFSET(INDIRECT("A1"),0,0)',
      "OFFSET(IF(TRUE,Missing!A1),0,0)",
      "OFFSET(IF(TRUE,'My S'!A1),0,0)",
      "OFFSET(INDEX({1,2},1),0,0)",
      "OFFSET(IF(TRUE,A1),1/0,0)",
      "OFFSET(IF(TRUE,A1),-1,0)",
      "OFFSET(IF(TRUE,税率),0,0)",
      "OFFSET(IF(TRUE,LHS),0,0)",
      "OFFSET(IF(TRUE,A1),0,0",
    ].forEach((text) => assert.equal(mayResolveComputedOffset(text), false, text));
  });
});

describe("mayResolveComputedOffset over names and forms outside its tree", () => {
  it("refuses any name, LET with it, a name run on with a cell, and any space", () => {
    [
      "OFFSET(LET(x,B2,x),1,0)",
      "OFFSET(LET(a,A1,b_c,IF(TRUE,a),b_c),1,0)",
      "OFFSET(LET(z,IF(TRUE,LET(x,A13,y,x,A1)),A1),0,0)",
      "OFFSET(LET(z,IF(TRUE,LET(x,A13,LET(y,x,y))),A1),0,0)",
      "OFFSET(LET(x,A13foo,A1),0,0)",
      "OFFSET(LET(x,_A13,A1),0,0)",
      "OFFSET(LET(x,foo.A13,A1),0,0)",
      "OFFSET(LET(x,A13_,A1),0,0)",
      "OFFSET(LET(x,\\A13,A1),0,0)",
      "OFFSET(LET(x,IF(TRUE,foo.A13),A1),0,0)",
      "OFFSET(IF(TRUE,rate),0,0)",
      "OFFSET(LET(x1,A1,x1),0,0)",
      "OFFSET(LET(x,A1,y),0,0)",
      "OFFSET(LET(x,y,A1,y,A2,x),0,0)",
      "OFFSET(LET(x,IF (FALSE,A13),A1),0,0)",
      "OFFSET(LET(x,INDEX (A13:A14,1),A1),0,0)",
      "OFFSET(IF(TRUE (),A1),0,0)",
      "OFFSET(IF(TRUE,A1), 0,0)",
    ].forEach((text) => assert.equal(mayResolveComputedOffset(text), false, text));
  });

  it("refuses a cell off the grid, an empty argument, a chained comparison, and a group outside INDEX's area", () => {
    [
      "OFFSET(IF(TRUE,XFE1),0,0)",
      "OFFSET(IF(TRUE,A1048577),0,0)",
      "OFFSET(IF(TRUE,A1,),0,0)",
      "OFFSET(IF(,A1),0,0)",
      "OFFSET(IF(1<2<3,A1),0,0)",
      "OFFSET(IF(TRUE,(A1)),0,0)",
      "OFFSET(IF((TRUE),A1),0,0)",
      "OFFSET(IF(TRUE,A1:B2:C3),0,0)",
      "OFFSET(INDEX(A1:A4,AND(A1)),0,0)",
      "OFFSET(IF(TRUE,A1),0,0)+1",
      "OFFSET(IF(TRUE,A1),0,0) ",
      "IF(TRUE,OFFSET(A1,0,0))",
      "OFFSET(IF(TRUE,A2,ıF(TRUE,A13)),0,0)",
      "OFFSET(IF(FALſE,A13,A2),0,0)",
      `OFFSET(IF(TRUE,A2,${"(".repeat(DEEP_NESTING)}A1${")".repeat(DEEP_NESTING)}),0,0)`,
      `OFFSET(${"IF(TRUE,".repeat(DEEP_NESTING)}A1${")".repeat(DEEP_NESTING)},0,0)`,
    ].forEach((text) => assert.equal(mayResolveComputedOffset(text), false, text));
  });
});

describe("isPermittedContext", () => {
  it("permits one reading call over cells, ranges, values and spans ending in cells or permitted OFFSETs", () => {
    [
      "=SUM(OFFSET(IF(TRUE,A3),0,0):A4)",
      "SUM(A1:OFFSET(INDEX(A1:A4,IF(TRUE,2)),0,0))",
      "=ROWS(OFFSET(IF(TRUE,A3),0,0):A4)",
      "=COUNTBLANK(A1:OFFSET(CHOOSE(1,A3),0,0))",
      "=SUM(OFFSET(IF(TRUE,A3),0,0):OFFSET(IF(TRUE,A4),0,0),B1:B2,1)",
      "=ROWS(A1:OFFSET(IF(TRUE,A1),1,0),1)",
    ].forEach((formula) => assert.equal(isPermittedContext(formula), true, formula));
  });

  it("refuses a sheet, a space, a catcher, a self-reading call, an operator, a choice or any other call around it", () => {
    [
      "=COUNTBLANK(Sheet2!A1:OFFSET(IF(TRUE,A2),0,0))",
      "=COUNTIF('Sheet2'!A1:OFFSET(IF(TRUE,A2),0,0),1)",
      "=ROWS(A1:OFFSET(IF(TRUE,A3),0,0) A2:A3)",
      "=ROWS((A1:OFFSET(IF(TRUE,A3),0,0),A1:IFERROR(1/0,A2)))",
      "=ROWS(A1:OFFSET(IF(TRUE,A3),0,0))+LEN(FORMULATEXT(A13))",
      "=SUM(A1:OFFSET(IF(TRUE,A3),0,0))+1",
      "=SUM(A1:OFFSET(IF(TRUE,A3),0,0),A1:IF(TRUE,A2))",
      "=IF(FALSE,ROWS(A1:OFFSET(IF(NOT(FALSE),A1),1,0)),42)",
      "=SUM(A1:OFFSET(LET(x,A1,x),0,0))",
      "=SUM(B1:OFFSET(IF(TRUE,A3),0,0):A1)",
      '=SUM(A1:INDIRECT("A2"))',
      "=COUNTIF(A1:OFFSET(IF(TRUE,A3),0,0),1)",
      "=SUM(A1:OFFSET(IF(TRUE,A3),0,0)",
    ].forEach((formula) => assert.equal(isPermittedContext(formula), false, formula));
  });
});
