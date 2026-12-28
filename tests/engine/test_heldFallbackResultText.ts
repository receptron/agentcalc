import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { heldResultReferences, isHeldResult } from "../../src/engine/heldFallbackResult.ts";

describe("isHeldResult", () => {
  it("is an aggregate over held references and written values, or a held reference computed with a number", () => {
    [
      "SUM(OFFSET(A1,RAND(),0))",
      "sum( OFFSET(A1,RAND(),0) , 3 )",
      "SUM(A2,OFFSET(A1,RAND(),0))",
      "SUM(A1:A2,OFFSET(A1,RAND(),0))",
      "MIN(OFFSET(A1,RAND(),0),A1:OFFSET(A1,RAND()*2,0))",
      'COUNTA(INDIRECT("A"&RANDBETWEEN(1,3)))',
      "AVERAGE(OFFSET(A1,RAND(),0):A3)",
      "PRODUCT(OFFSET(A11,RAND(),0),2)",
      "OFFSET(A1,RAND(),0)+1",
      "OFFSET(A1,RAND(),0) / 2.5",
      "10-OFFSET(A1,RAND(),0)",
      "2*A1:OFFSET(A1,RAND(),0)",
    ].forEach((text) => assert.ok(isHeldResult(text), text));
  });

  it("finds the references it is calculated from, in the order written", () => {
    const references = (text: string): string[] => (heldResultReferences(text) ?? []).map(({ start, end }) => text.slice(start, end));
    assert.deepEqual(references("SUM( OFFSET(A1,RAND(),0) ,3,A1:OFFSET(B1,RAND(),0))"), ["OFFSET(A1,RAND(),0)", "A1:OFFSET(B1,RAND(),0)"]);
    assert.deepEqual(references("OFFSET(A1,RAND(),0) / 2.5"), ["OFFSET(A1,RAND(),0)"]);
    assert.deepEqual(references("10-OFFSET(A1,RAND(),0)"), ["OFFSET(A1,RAND(),0)"]);
    assert.equal(heldResultReferences("SUM(A1)"), null);
  });

  it("is nothing else", () => {
    [
      "",
      "OFFSET(A1,RAND(),0)",
      "SUM()",
      "SUM(A1)",
      "SUM(3)",
      "SUM(OFFSET(A1,RAND(),0),RAND())",
      "SUM(OFFSET(A1,RAND(),0),B:B)",
      'SUM(OFFSET(A1,RAND(),0),"3")',
      "SUM(OFFSET(A1,RAND(),0))+1",
      "SUM(OFFSET(A1,RAND(),0)),1",
      'SUMIF(OFFSET(A1,RAND(),0),">0")',
      "SUMX(OFFSET(A1,RAND(),0))",
      "OFFSET(A1,RAND(),0)+OFFSET(A1,RAND(),0)",
      "OFFSET(A1,RAND(),0)+A1",
      "OFFSET(A1,RAND(),0)^2",
      "-OFFSET(A1,RAND(),0)",
      "OFFSET(A1,RAND(),0)&1",
      "1+2",
      "SUM(Sheet2!A1,OFFSET(A1,RAND(),0))",
    ].forEach((text) => assert.ok(!isHeldResult(text), text));
  });
});
