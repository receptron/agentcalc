// Whether a match type's text answers only values, so an error it answers was calculated, not read from a cell.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answersOnlyValues } from "../../src/engine/valueAnswer.ts";

const BUILT_IN = new Set(["IF", "IFS", "CHOOSE", "SWITCH", "IFERROR", "IFNA", "NA", "SUM", "LET", "RAND", "INDEX", "OFFSET", "INDIRECT", "XLOOKUP", "ABS"]);
const isPublicBuiltIn = (name: string): boolean => BUILT_IN.has(name.toUpperCase());
const answersValues = (text: string): boolean => answersOnlyValues(text, isPublicBuiltIn);

describe("answersOnlyValues", () => {
  it("permits literals, calculations and choices whose every answer is one", () => {
    ["", "1", '"a"', "TRUE", "#N/A", "{1,2}", "1/0", "NA()", "B1+1", "-A1", "SUM(LET(x,1,x))", "ABS(A1)", "(A1&1)"].forEach((text) =>
      assert.equal(answersValues(text), true, text),
    );
    ["IF(RAND()>0.4,NA(),SUM(LET(x,1,x)))", "IF(RAND()>0.4,NA(),B1+1)", "if(A1,1,2)", "IF(A1,1)", "IF(A1,,2)", "(IF(A1,1,2))"].forEach((text) =>
      assert.equal(answersValues(text), true, text),
    );
    ["SINGLE(Z9+1)", "@(Z9+1)", "@SUM(Z9,1)", "IF(A1,NA(),SINGLE(B1*2))", "single(1)"].forEach((text) => assert.equal(answersValues(text), true, text));
    ["IFS(A1,1,B1,2)", "CHOOSE(A1,1,B1+1)", "SWITCH(A1,1,2,3)", "SWITCH(A1,1,2)", "IFERROR(A1+1,0)", "IFNA(B1*2,NA())", "IF(A1,IF(B1,1,2),3)"].forEach((text) =>
      assert.equal(answersValues(text), true, text),
    );
  });

  it("refuses a text that may answer a reference, in any answer of a choice", () => {
    ["A1", "(A1)", "Sheet2!A1", "A1:A2", "A2#", "name", "INDEX(A1:A2,1)", "OFFSET(A1,0,0)", 'INDIRECT("A1")', "LET(x,A1,x)"].forEach((text) =>
      assert.equal(answersValues(text), false, text),
    );
    ["IF(RAND()<2,A1)", "IF(RAND()<2,NA(),A1)", "IF(A1,1,(B1))", "IFS(A1,1,TRUE,B1)", "CHOOSE(1,A1,1)", "IFERROR(A1,1)", "IFNA(1,A1)"].forEach((text) =>
      assert.equal(answersValues(text), false, text),
    );
    ["SINGLE(A1)", "@A1", "@(A1)", "@+A1", "SINGLE(A1:A2)", "SINGLE(1,2)", "SINGLE()", "@", "SINGLE(IF(A1,B1,1))", "SINGLE (1)"].forEach((text) =>
      assert.equal(answersValues(text), false, text),
    );
    ["SWITCH(1,1,A1)", "SWITCH(1,1,2,A1)", "IF(A1,IF(B1,1,C1),3)", "IF (A1,1,2)", "IF(A1)", "LET(x,1,x)", "UNKNOWN(1)", "A1 B1"].forEach((text) =>
      assert.equal(answersValues(text), false, text),
    );
  });
});
