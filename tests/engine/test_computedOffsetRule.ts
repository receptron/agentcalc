import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mayResolveComputedOffset } from "../../src/engine/computedOffsetRule.ts";

describe("mayResolveComputedOffset", () => {
  it("permits choosing, logical and reference calls deciding by written values over cells and bound names", () => {
    [
      "OFFSET(IF(TRUE,A3),0,0)",
      "OFFSET(CHOOSE(1,A3),0,0)",
      "OFFSET(INDEX(A1:A4,IF(TRUE,2)),0,0)",
      "OFFSET(OFFSET(IF(TRUE,A1),1,0),1,0)",
      "OFFSET(LET(x,B2,x),1,0)",
      "OFFSET(LET(a,A1,b_c,IF(TRUE,a),b_c),1,0)",
      "OFFSET(INDEX((A1:A2,A3:A4),1,1,IF(1<0.5,1,2)),0,0)",
      "OFFSET(IF(NOT(FALSE),$A2,A$3),0,0,2,1)",
      "OFFSET(IFS(FALSE,A1,AND(TRUE,1<2),A2),0,0)",
      "OFFSET(SWITCH(2,1,A1,2,A2,A3),IF(TRUE,1),0)",
      "OFFSET(IF(TRUE,LOG10),0,0)",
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

describe("mayResolveComputedOffset over names", () => {
  it("refuses a name no LET binds, a LET name a cell could be read in, a name run on with a cell, and any space", () => {
    [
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
});
