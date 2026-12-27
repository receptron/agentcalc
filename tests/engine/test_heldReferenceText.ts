import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isHeldReference, referenceEnds } from "../../src/engine/heldReferenceText.ts";

describe("referenceEnds", () => {
  it("splits at range operators outside brackets and literals", () => {
    assert.deepEqual(referenceEnds("A1:OFFSET(A1:A3,1,0)"), ["A1", "OFFSET(A1:A3,1,0)"]);
    assert.deepEqual(referenceEnds(' INDIRECT("A1:A"&RAND()) '), ['INDIRECT("A1:A"&RAND())']);
    assert.deepEqual(referenceEnds("A1 : B2:C3"), ["A1", "B2", "C3"]);
    assert.deepEqual(referenceEnds(""), [""]);
  });
});

describe("isHeldReference", () => {
  it("permits a whole drawing OFFSET or INDIRECT, and a range with a drawing end", () => {
    [
      "OFFSET(A1,RAND(),0)",
      "OFFSET($A$1:$A$3,0,IF(TRUE,RAND()*2))",
      'INDIRECT("A"&RANDBETWEEN(1,3))',
      'indirect("a1:a"&RANDBETWEEN(1,3))',
      "A1:OFFSET(A1,RANDBETWEEN(2,2),0)",
      "OFFSET(A1,RAND(),0):A3",
      'A1:INDIRECT("A"&RANDBETWEEN(3,3))',
      "A1:INDEX(A1:A12,RANDBETWEEN(3,3))",
      "INDEX(A1:B12,1,RAND()*2):OFFSET(A1,RAND(),0)",
    ].forEach((text) => assert.ok(isHeldReference(text), text));
  });

  it("refuses every other writing", () => {
    [
      "",
      "A1",
      "A1:A3",
      "OFFSET(A1,1,0)",
      "OFFSET(A1,RAND(),0,1)",
      "OFFSET(Sheet2!A1,RAND(),0)",
      "INDEX(A1:A12,RAND())",
      'INDIRECT("A"&A2)',
      'INDIRECT("Sheet2!A"&RAND())',
      'INDIRECT("A"&RAND(),FALSE)',
      "A1:OFFSET(A1:A2,RAND(),0)",
      "A1:INDEX(A1:A12,A2)",
      "A1:INDEX(Sheet2!A1:A12,RAND())",
      "Sheet2!A1:OFFSET(Sheet2!A1,RAND(),0)",
      "A1:A2:OFFSET(A1,RAND(),0)",
      "A1:OFFSET(A1,RAND(),0)+1",
      "(A1:OFFSET(A1,RAND(),0))",
      "A1:SUM(OFFSET(A1,RAND(),0))",
    ].forEach((text) => assert.ok(!isHeldReference(text), text));
  });
});
