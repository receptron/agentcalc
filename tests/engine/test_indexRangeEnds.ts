// Which arguments are a range chain waiting on INDEX calls that pick from written references, and where the first stands.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { indexRangeEnd, picksWrittenReference } from "../../src/engine/indexRangeEnds.ts";

const spelled = (text: string): string | null => {
  const span = indexRangeEnd(text);
  return span && text.slice(span.start, span.end);
};

describe("indexRangeEnd", () => {
  it("finds the first INDEX call of a chain waiting on INDEX calls each permitted", () => {
    const cases: readonly (readonly [string, string])[] = [
      ["A1:INDEX(A1:A4,IF(RAND()<0.5,1,3))", "INDEX(A1:A4,IF(RAND()<0.5,1,3))"],
      ["INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,1,2)):A4", "INDEX((A1:A2,A3:A4),1,1,IF(RAND()<0.5,1,2))"],
      ["INDEX(A1:A4,1):INDEX(A1:A4,RAND()*4)", "INDEX(A1:A4,1)"],
      ["A1:INDEX(A1:B4,RAND()*4):INDEX(A1:B4,1,1):B2", "INDEX(A1:B4,RAND()*4)"],
      ["Sheet2!A1:INDEX(Sheet2!A1:A4,2)", "INDEX(Sheet2!A1:A4,2)"],
      ["A1:INDEX(A1:C4,2,IF(RAND()<0.5,1,3))", "INDEX(A1:C4,2,IF(RAND()<0.5,1,3))"],
      ['A1:INDEX(A1:A4,IF(B1=":",1,2))', 'INDEX(A1:A4,IF(B1=":",1,2))'],
    ];
    cases.forEach(([text, calls]) => assert.deepEqual(spelled(text), calls, text));
  });

  it("finds none in any other text", () => {
    const others = [
      "",
      "A1:A4",
      "INDEX(A1:A4,2)",
      "A1:INDEX(A1:A4,2)+1",
      "A1:5",
      "A1:(1/0)",
      "A1:IF(RAND()<0.5,A1,A3)",
      "A1:OFFSET(A1,2,0)",
      "A1:(INDEX(A1:A4,2))",
      "A1:INDEX({1;2;3},2)",
      "A1:INDEX(A1:A4,{1;2})",
      "A1:INDEX(A1:A4,B1:B2)",
      "A1:INDEX(A1:A4)",
      "A1:INDEX(A1:A4,1,1,1,1)",
      " A1:INDEX(A1:A4,2)",
      "#REF!:INDEX(A1:A4,2)",
      "A1:INDEX(A1:A4,2):OFFSET(A1,1,0)",
      'SUM("A1:INDEX(A1:A4,2)")',
      "A1:INDEX (A1:A4,2)",
      "A1:INDEX(A:A,2)",
      "A1:INDEX((Missing!A:A,A1:A4),1,1,2)",
      "INDEX(A1:A4,2):INDEX({1;2},1)",
    ];
    others.forEach((text) => assert.equal(indexRangeEnd(text), null, text));
  });
});

describe("picksWrittenReference", () => {
  it("permits INDEX over a written reference or union, each area bounded, with positions answering no table", () => {
    ["INDEX(A1:A4,2)", "INDEX((A1:A2,B1:B2),1,1,2)", "index(A1:A9,RAND())", "INDEX(Sheet2!A1:B4,1,2)"].forEach((text) =>
      assert.equal(picksWrittenReference(text), true, text),
    );
  });
  it("refuses any other text", () => {
    [
      "INDEX({1,2},1)",
      "INDEX(A1:A4,{1;2})",
      "INDEX(A1:A4,A1:A2)",
      "INDEX(A1:A4)",
      "INDEX(X,1)",
      "OFFSET(A1,1,0)",
      "INDEX(A1:A4,1)+1",
      "INDEX(A:A,1)",
      "INDEX(1:1,1,1)",
      "INDEX((Missing!A:A,A1:A4),1)",
      "",
    ].forEach((text) => assert.equal(picksWrittenReference(text), false, text));
  });
});
