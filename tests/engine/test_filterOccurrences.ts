import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { filterOccurrences, withSpansWritten, writtenAs } from "../../src/engine/filterOccurrences.ts";

/** The texts `filterOccurrences` finds in `formula`. */
const found = (formula: string): string[] => filterOccurrences(formula).map(({ start, end }) => formula.slice(start, end));

const REFUSED_SHAPES = [
  "FILTER(A1:A2,A1:A2>0,OFFSET(A1,1,0))",
  "FILTER(A1:A2,A1:A2>0,OFFSET(A1,A3,0))",
  "FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND()+A3,0))",
  "FILTER(A1:A2,A1:A2>0,OFFSET(A1,(RAND()),0))",
  "FILTER(A1:A2,A1:A2>0,OFFSET(A1,-RAND(),0))",
  "FILTER(A1:A2,A1:A2>0,OFFSET(A1,IF(FALSE,RAND()),0))",
  "FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0,1))",
  "FILTER(A1:A2,A1:A2>0,OFFSET(Sheet2!A1,RAND(),0))",
  "FILTER(A1:A2,A1:A2>0,OFFSET(XFE1,RAND(),0))",
  "FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0)+1)",
  "FILTER(A1:A2,A1:A2>0,INDIRECT(RAND()))",
  "FILTER(A1:A2,B1:B2>0,OFFSET(A1,RAND(),0))",
  "FILTER(A1:A2,A1:A2>A3,OFFSET(A1,RAND(),0))",
  "FILTER(A1:A2,A1:A2>-1,OFFSET(A1,RAND(),0))",
  "FILTER(Sheet2!A1:A2,Sheet2!A1:A2>0,OFFSET(A1,RAND(),0))",
  "FILTER(A1:A2,A1:A2>0)",
  "FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0),1)",
  "MYFILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0))",
  '"FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0))"',
  "FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0)",
];

const REFUSED_FORMS = [
  "MAP({1,2},LAMBDA(v,FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0))))",
  "LAMBDA(x,FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0)))(1)",
  "LET(RAND,LAMBDA(1),FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0)))",
  "COUNTBLANK(ROWS(FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0))))",
  "SUM(FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0)))",
  "FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0))+1",
  "POWER(FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0)),FILTER(A1:A2,A1:A2>0,OFFSET(A1,1,0)))",
  'FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0))&"|"&RAND()&"|"&RAND()',
  'POWER(F,FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND()*2,0)))&"|"&RAND()',
  'ROWS(FILTER(A1:A2,A1:A2>0,A1:OFFSET(A1,RAND(),0)))&"|"&RAND()',
  "POWER(FILTER(A1:A2,A1:A2>0,A1:OFFSET(A1,RAND(),0)),FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0)))",
  "POWER(FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND()*2,0)),f)",
  "POWER(\u0000,FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND()*2,0)))",
  "POWER(FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND()*2,0)),\u0000)",
  'ROW\u017F(FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND()*2,0)))&"|"&RAND()',
  'AB\u017F(FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND()*2,0))+0)&"|"&RAND()',
];

describe("filterOccurrences", () => {
  it("finds a FILTER's if_empty that is OFFSET of a written cell by a draw, in a permitted whole formula", () => {
    [
      ["FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0))", "OFFSET(A1,RAND(),0)"],
      ["ROWS(FILTER(A1:A2,A1:A2>99,OFFSET(A11,RAND()*2,0)))", "OFFSET(A11,RAND()*2,0)"],
      ["filter($A$1:$A$3,$A$1:$A$3<=2.5,offset($B$1,0,IF(TRUE,RAND()-2)))", "offset($B$1,0,IF(TRUE,RAND()-2))"],
      ["FILTER( A1:A2 , A1:A2 <> 3 , OFFSET( A1 , RANDBETWEEN(0,1) , 1 ) )", "OFFSET( A1 , RANDBETWEEN(0,1) , 1 )"],
      ["FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND()<0.5,RAND()))", "OFFSET(A1,RAND()<0.5,RAND())"],
      ["abs(FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0))+0)", "OFFSET(A1,RAND(),0)"],
      ["FILTER(A1:A2,A1:A2>0,OFFSET(A1:A2,RAND(),0))", "OFFSET(A1:A2,RAND(),0)"],
      ["ROWS(FILTER(A1:A2,A1:A2>0,A1:OFFSET(A1,RAND(),0)))", "A1:OFFSET(A1,RAND(),0)"],
      [' ROWS(FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0)))&"|"&RAND() ', "OFFSET(A1,RAND(),0)"],
    ].forEach(([formula = "", fallback]) => assert.deepEqual(found(formula), [fallback], formula));
  });

  it("finds each of two written alike, in order", () => {
    const one = "FILTER(A1:A2,A1:A2>99,OFFSET(A1,RAND(),0))";
    const spans = filterOccurrences(`POWER(${one},${one})`);
    assert.equal(spans.length, 2);
    assert.ok((spans[0]?.end ?? 0) <= (spans[1]?.start ?? 0));
  });

  it("finds nothing outside the permitted shape", () => {
    REFUSED_SHAPES.forEach((formula) => assert.deepEqual(found(formula), [], formula));
  });

  it("finds nothing in a formula outside the permitted forms", () => {
    REFUSED_FORMS.forEach((formula) => assert.deepEqual(found(formula), [], formula));
  });
});

describe("writtenAs", () => {
  it("is the stored formula, its equals sign and ASCII letter case aside", () => {
    assert.ok(writtenAs("=rows(filter(a1:a2,a1:a2>0,offset($a$1,rand(),0)))", "ROWS(FILTER(A1:A2,A1:A2>0,OFFSET($A$1,RAND(),0)))"));
    assert.ok(writtenAs(" =ABS(F+0) ", "ABS(F+0)"));
  });

  it("is not a formula the engine rewrote, or one equal only under Unicode case folding", () => {
    assert.ok(!writtenAs("=ROWS(B:B)", "ROWS(B1:B1048576)"));
    assert.ok(!writtenAs("=ROWS(@A1)", "ROWS(A1)"));
    assert.ok(!writtenAs("=ROW\u017F(A1)", "ROWS(A1)"));
    assert.ok(!writtenAs("", "ROWS(A1)"));
  });
});

describe("withSpansWritten", () => {
  it("writes each span as its replacement and leaves the rest as written", () => {
    assert.equal(
      withSpansWritten(
        "a(bc)d(ef)",
        [
          { start: 2, end: 4 },
          { start: 7, end: 9 },
        ],
        (text) => text.toUpperCase(),
      ),
      "a(BC)d(EF)",
    );
    assert.equal(
      withSpansWritten("abc", [], () => "x"),
      "abc",
    );
  });
});
