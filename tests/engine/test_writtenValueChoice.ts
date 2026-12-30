// answersWrittenValue: which texts answer only values written in them, so no reference need be looked for in them.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answersWrittenValue } from "../../src/engine/writtenValueChoice.ts";
import { choiceAnswerTexts } from "../../src/engine/writtenReferenceChoice.ts";

describe("answersWrittenValue", () => {
  it("holds for a literal and for choices whose every answer is one, whatever decides them", () => {
    [
      "1",
      " -2.5 ",
      "1E3",
      ".5",
      "TRUE",
      "false",
      '"a"',
      '""',
      "#N/A",
      "#DIV/0!",
      "(1)",
      "IF(LEN(SPARKLINE({1,2}))=0,1,2)",
      'IF(A1,"a",#N/A)',
      "IF(Missing!A1,1,2)",
      "CHOOSE(RAND()*2+1,1,2)",
      "IFS(A1,1,TRUE,2)",
      "SWITCH(A1,0,1,2)",
      "SWITCH(A1,0,1)",
      'IF(c,IF(d,TRUE,"b"),-2.5)',
      "(IF((c),(1),2))",
    ].forEach((text) => assert.equal(answersWrittenValue(text), true, text));
  });

  it("fails for a reference, a calculation, an array, an empty answer or any other choice or call", () => {
    [
      "",
      "A1",
      "S!A1",
      "A1:A2",
      "1+0",
      "-A1",
      "{1,2}",
      "SPARKLINE({1,2})",
      "IF(c,1)",
      "IF(c,1,)",
      "IF(c,1,A1)",
      "IF(c,A1,2)",
      "IF(c,1,{1,2})",
      "IF(c,1,2)+0",
      "IF(c,1,IF(d,1,A1))",
      "IF(c,1,LEN(A1))",
      "CHOOSE(1)",
      "CHOOSE(1,1,A1)",
      "IFS(c,1,d,A1)",
      "SWITCH(n,1,A1,2)",
      "SWITCH(n,1,1,A1)",
      "IFERROR(1,2)",
      "IFNA(1,2)",
      "LET(x,1,x)",
      "IF (c,1,2)",
      "(1,2)",
      "1 2",
      '"a',
    ].forEach((text) => assert.equal(answersWrittenValue(text), false, text));
  });
});

describe("choiceAnswerTexts", () => {
  it("lists the answers of IF, CHOOSE, IFS and SWITCH, deciders left out, and null for any other text", () => {
    assert.deepEqual(choiceAnswerTexts("IF(c,1,2)"), ["1", "2"]);
    assert.deepEqual(choiceAnswerTexts("IF(c,1)"), [""]);
    assert.deepEqual(choiceAnswerTexts("CHOOSE(i,1,2,3)"), ["1", "2", "3"]);
    assert.deepEqual(choiceAnswerTexts("IFS(a,1,b,2)"), ["1", "2"]);
    assert.deepEqual(choiceAnswerTexts("SWITCH(n,0,1,2)"), ["1", "2"]);
    assert.deepEqual(choiceAnswerTexts("SWITCH(n,0,1,5,2)"), ["1", "2"]);
    ["IFERROR(1,2)", "SUM(1,2)", "IF (c,1,2)", "1", "", "IF(c,1,2)+0"].forEach((text) => assert.equal(choiceAnswerTexts(text), null, text));
  });
});
