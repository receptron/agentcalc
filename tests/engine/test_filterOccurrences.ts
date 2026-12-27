import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { filterOccurrences, withSpansWritten } from "../../src/engine/filterOccurrences.ts";

/** The texts `filterOccurrences` finds in `formula`. */
const found = (formula: string): string[] => filterOccurrences(formula).map(({ start, end }) => formula.slice(start, end));

describe("filterOccurrences", () => {
  it("finds a FILTER's if_empty that is OFFSET of a written cell by a draw, in a permitted whole formula", () => {
    [
      ["FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0))", "OFFSET(A1,RAND(),0)"],
      ["ROWS(FILTER(A1:A2,A1:A2>99,OFFSET(A11,RAND()*2,0)))", "OFFSET(A11,RAND()*2,0)"],
      ["filter($A$1:$A$3,$A$1:$A$3<=2.5,offset($B$1,0,IF(TRUE,RAND()-2)))", "offset($B$1,0,IF(TRUE,RAND()-2))"],
      ["FILTER( A1:A2 , A1:A2 <> 3 , OFFSET( A1 , RANDBETWEEN(0,1) , 1 ) )", "OFFSET( A1 , RANDBETWEEN(0,1) , 1 )"],
      ["FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND()<0.5,RAND()))", "OFFSET(A1,RAND()<0.5,RAND())"],
      ["abs(FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0))+0)", "OFFSET(A1,RAND(),0)"],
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
    [
      "FILTER(A1:A2,A1:A2>0,OFFSET(A1,1,0))",
      "FILTER(A1:A2,A1:A2>0,OFFSET(A1,A3,0))",
      "FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND()+A3,0))",
      "FILTER(A1:A2,A1:A2>0,OFFSET(A1,(RAND()),0))",
      "FILTER(A1:A2,A1:A2>0,OFFSET(A1,-RAND(),0))",
      "FILTER(A1:A2,A1:A2>0,OFFSET(A1,IF(FALSE,RAND()),0))",
      "FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0,1))",
      "FILTER(A1:A2,A1:A2>0,OFFSET(A1:A2,RAND(),0))",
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
      "MAP({1,2},LAMBDA(v,FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0))))",
      "LAMBDA(x,FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0)))(1)",
      "LET(RAND,LAMBDA(1),FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0)))",
      "COUNTBLANK(ROWS(FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0))))",
      "SUM(FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0)))",
      "FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0))+1",
      "POWER(FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0)),FILTER(A1:A2,A1:A2>0,OFFSET(A1,1,0)))",
      'FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0))&"|"&RAND()&"|"&RAND()',
      'POWER(F,FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND()*2,0)))&"|"&RAND()',
      "POWER(FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND()*2,0)),f)",
    ].forEach((formula) => assert.deepEqual(found(formula), [], formula));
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
