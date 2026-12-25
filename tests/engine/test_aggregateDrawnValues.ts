// Which AGGREGATE arguments are taken as drawn values (calculated once, ahead of the call, as LET binds them). A
// workbook function counts as drawing: the predicate cannot tell, and what it answers is a value.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
// The built-ins are registered when the engine loads, and the predicate asks the registry about each call.
import "../../src/engine/index.ts";
import { functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";
import { isDrawnValue } from "../../src/engine/aggregateDrawnValues.ts";
import { letBoundParts } from "../../src/engine/letBoundParts.ts";

const WORKBOOK_K: FunctionDefinition = { name: "K", minArgs: 0, maxArgs: 1, handler: () => 1 };
// Excel's limit on nesting, counting RAND's own bracket.
const EXCEL_NESTING = 64;
// LET takes at most this many names before its calculation.
const LET_MOST_NAMES = 126;
const LONG_NAME_LENGTH = 40000;
const withK = (text: string): boolean => functionRegistry.withOverlay(new Map([["K", WORKBOOK_K]]), () => isDrawnValue(text));

describe("isDrawnValue", () => {
  it("takes a drawing calculation that can answer only a value", () => {
    [
      "RAND()",
      "RANDARRAY(2)",
      "SEQUENCE(3)*RAND()",
      "RANDARRAY(2)/{1,0}",
      "RANDARRAY(2,1,0,1,FALSE,)",
      'IFERROR(IFS(TRUE,RAND(),1),"2")',
      `${"ABS(".repeat(EXCEL_NESTING - 1)}RAND()${")".repeat(EXCEL_NESTING - 1)}`,
      'IF(RANDARRAY(2)>0.5,"t",1)',
      "IF (RAND()>0,{1,2},NA())",
      "IF(RAND()>0,RANDARRAY(2),#N/A)",
      "TAKE(RANDARRAY(3),2)",
      "NOW()",
      "RANDBETWEEN(1,3)>2",
      "(RAND()+1)*{1,2}",
      'IF(RAND()<0.5,",",1)',
    ].forEach((text) => assert.equal(isDrawnValue(text), true, text));
  });

  it("takes one call of a workbook function, whatever it is given", () => {
    ["K()", "K(A1)", "K(A1:A4)", "K(Sheet2!A1)", " K(1) ", "K()+1", "K(A1:A4)+1", "SUM(K(Sheet2!A1))"].forEach((text) => assert.equal(withK(text), true, text));
  });

  it("leaves a text that draws nothing, may answer a reference, names a callback or draws a chart", () => {
    [
      "",
      "SEQUENCE(3)",
      "A1:A4",
      "RANDARRAY(2)+A1:A2",
      "A1#+RAND()",
      "IF(RAND()<0.5,A1,A2)",
      "OFFSET(A1,RANDBETWEEN(0,1),0)",
      'INDIRECT("A"&RANDBETWEEN(1,2))',
      "RANDARRAY(2)+INDEX(A1,1)",
      "MAP(RANDARRAY(2),LAMBDA(z,z))",
      "SPARKLINE(RANDARRAY(2))",
      "Sheet2!A1+RAND()",
      "(RAND(),RAND())",
      "SUM((RAND(),1))",
      "x+RAND()",
      "RANDARRAY(2)*SUM(A1:A2)",
      "IF(RAND()<0.5,5,LAMBDA(2))",
      "#N/A/FOO(1)+RAND()",
      'IFERROR(#N/A/INDIRECT("A1"),RAND())',
      'IFERROR(1RAND(),"2")',
      'IFERROR(.RAND(),"2")',
      'IFERROR(RAND(1),"2")',
      'IFERROR(RANDBETWEEN(1),"2")',
      'IFERROR(RAND(#N/A),"2")',
      'IFERROR(ABS(1,RAND()),"2")',
      'IFERROR(RAND (),"2")',
      'IFERROR(SUM({RAND()}),"2")',
      'IFERROR(SUM({1,RAND()}),"2")',
      `${"ABS(".repeat(EXCEL_NESTING)}RAND()${")".repeat(EXCEL_NESTING)}`,
    ].forEach((text) => assert.equal(isDrawnValue(text), false, text));
    ["K(A1)+A1:A2", "K(SPARKLINE({1,2}))", "UNKNOWN(1)"].forEach((text) => assert.equal(withK(text), false, text));
  });
});

describe("isDrawnValue of a LET", () => {
  it("takes a LET written only with built-in calls, logicals, numbers, operators and its names bound before as values", () => {
    ["LET(z,RANDARRAY(2),z)", " LET(x, RAND(), y, x*2, x+y) ", 'LET(x,1,RAND()+x&"x")'].forEach((text) => assert.equal(isDrawnValue(text), true, text));
    [
      "LET(z,A1:A2,z+RAND())",
      "LET(z,RAND(),IF(z<0.5,A1,A2))",
      "LET(z,RAND(),z(1))",
      "LET(z,y,y,RAND(),z)",
      "LET(z,RAND(),z:A2)",
      "LET(z,RAND(),z,1,z)",
      "LET(z,,z+RAND())",
      "LET(z,RAND(),MAP(z,LAMBDA(v,v)))",
      "LET(z,RAND(),LET(y,z,y))",
      "LET(z,RAND(),LET(y,1,y+z))",
      "LET(z,RAND(),LET(z,1,z))",
      "LET(x,A1,y,RAND(),OFFSET(x,RANDBETWEEN(0,2),0))",
      "LET(x,A1,y,RAND(),IF(y<0.5,x,1))",
      "LET(x,A1+0*RAND(),x)",
      "LET(x,(A1),y,RAND(),x+y)",
      "LET(x,1,IFERROR(#N/A/LET(x,1,x),RAND()*0))",
      "LET(z,RAND(),z)+1",
      "(LET(z,RAND(),z))",
      "LET(A1,RAND(),A1)",
      "LET(z,RAND())",
      "LET(x,RAND(),x+A1)",
      'LET(x,INDIRECT("A1"),y,RAND(),x+y)',
      "LET(x,RAND(),TRUE(1)+x)",
      'LET(x,RAND(),INDIRECT(IF(x<0.5,"A1","A2")))',
      'LET(x,RAND(),""LAMBDA(1))',
      "LET(x,RAND(),MAP(x,Z9))",
      "LET(x,RAND(),IFERROR(1x,x))",
      "LET(ß,RAND(),IFERROR(1ß,ß))",
    ].forEach((text) => assert.equal(isDrawnValue(text), false, text));
    ["LET(x,RAND(),K((A1,A2))+x)", "LET(x,K(),y,RAND(),x+y)", "LET(x,RAND(),MAP(x,K))"].forEach((text) => assert.equal(withK(text), false, text));
  });
});

describe("letBoundParts", () => {
  it("splits a LET up to the count it takes, and no further", () => {
    const written = (count: number): string => `LET(${Array.from({ length: count }, (_, at) => `_n${at},${at}`).join(",")},RAND())`;
    assert.equal(letBoundParts(written(LET_MOST_NAMES))?.length, LET_MOST_NAMES + 1);
    assert.equal(letBoundParts(written(LET_MOST_NAMES + 1)), null);
  });

  it("splits no LET whose name scan passes over a call another scan reads", () => {
    ["#N/A/", "A1:", "A1#", "A1!", "$", "1", ".", "[", "]"].forEach((before) =>
      assert.equal(letBoundParts(`LET(x,RAND(),K(${before}LET(x,A2,x)))`), null, before),
    );
    assert.equal(letBoundParts("LET(x,1,#N/A/x)"), null);
    ["LET(x,1,1x)", "LET(x,RAND(),1A1+x)", "LET(x,RAND(),.A2+x)", "LET(x,RAND(),1LAMBDA(1))", "LET(x,RAND(),x (1))", "LET(x,RAND(),x%)"].forEach((text) =>
      assert.equal(letBoundParts(text), null, text),
    );
    assert.deepEqual(letBoundParts("LET(x,RAND(),LOG10(x))"), ["RAND()", "LOG10(0)"]);
    assert.deepEqual(letBoundParts('LET(x,1,RAND()+x&"x""y")'), ["1", 'RAND()+0&"x""y"']);
    assert.equal(letBoundParts('LET(x,RAND(),""INDIRECT("A1"))'), null);
    [
      "LET(x,SUM(1),sum,RAND(),x+sum)",
      "LET(sum,RAND(),SUM(1))",
      "LET(x,RAND(),TRUE (1)+x)",
      "LET(ß,RAND(),SS)",
      "LET(x,RAND(),y,x)",
      "LET(x,RAND(),x+y)",
      "LET(x,RAND(),IFERROR(SUM (1),x))",
      "LET (x,RAND(),x)",
    ].forEach((text) => assert.equal(letBoundParts(text), null, text));
    const longName = "a".repeat(LONG_NAME_LENGTH);
    assert.deepEqual(letBoundParts(`LET(${longName},RAND(),2)`), ["RAND()", "2"]);
    assert.deepEqual(letBoundParts("LET(x,1,y,TRUE,x+y*{1;2})"), ["1", "TRUE", "0+0*{1;2}"]);
  });
});
