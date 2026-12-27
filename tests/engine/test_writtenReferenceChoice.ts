// answersWrittenReference: which texts answer only references written in them.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { adjacentCallParts, answersWrittenReference } from "../../src/engine/writtenReferenceChoice.ts";

describe("answersWrittenReference", () => {
  it("holds for a sole reference and choices whose every answer is one", () => {
    [
      "A1",
      " $B$2 ",
      "S!A1:B3",
      "(A1)",
      "IF(RAND()<0.5,A11,A1)",
      "CHOOSE(2,A1,B4)",
      "IFS(x,A1,TRUE,B2)",
      "SWITCH(n,1,A1,B2)",
      "SWITCH(n,1,A1,2,B2)",
      "IF(c,IF(d,A1,B1),C1)",
    ].forEach((text) => assert.equal(answersWrittenReference(text), true, text));
  });

  it("fails for any other answer: a value, an empty one, another call or a catcher, a LET, a union", () => {
    [
      "",
      "5",
      '"A1"',
      "A1+0",
      "IF(c,A1)",
      "IF(c,A1,5)",
      "IF(c,A1,)",
      "CHOOSE(1)",
      "INDEX(A1:A5,4)",
      "OFFSET(A1,1,0)",
      "TAKE(A1:A2,1)",
      "LET(y,,IF(ISBLANK(y),A1,B1))",
      "IFERROR(INDEX(A1:A5,4),5)",
      "IFERROR(A1,5)",
      "IFNA(IF(c,A1,B1),)",
      "IF(c,IFERROR(A1,B1),C1)",
      "IF (TRUE,A2,A1)",
      "CHOOSE (1,A1,B1)",
      "IF(c,IF (d,A1,B1),C1)",
      "(A1,B1)",
      "IF(c,(A1,B1),A2)",
      "SWITCH(n,1,A1,2)",
      "IFS(x,A1,y,5)",
      "SUM(A1)",
    ].forEach((text) => assert.equal(answersWrittenReference(text), false, text));
  });
});

describe("adjacentCallParts", () => {
  it("reads a call whose name meets its parenthesis, and no spaced one", () => {
    assert.deepEqual(adjacentCallParts("IFERROR(A1,5)"), { name: "IFERROR", args: ["A1", "5"] });
    assert.deepEqual(adjacentCallParts(" (IFNA(A1,)) ")?.name, "IFNA");
    ["IFERROR (A1,5)", "IFNA\t(A1,5)", "A1", "", "(A1,B1)", "1+IF(c,A1,B1)"].forEach((text) => assert.equal(adjacentCallParts(text), null, text));
  });
});
