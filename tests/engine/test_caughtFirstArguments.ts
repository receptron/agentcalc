// Which IFERROR first arguments a read ahead looks past: those blankChoice.ts catches, in an argument read as a reference.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { withCaughtFirstArgumentsBlanked } from "../../src/engine/caughtFirstArguments.ts";

const readers = {
  readsAsReferences: (name: string): boolean => !["IF", "IFERROR", "LET", "CHOOSE"].includes(name),
  answersTable: (text: string): boolean => text.includes("{"),
  answersAlike: (text: string): boolean => !/RAND\(/i.test(text),
};
const blanked = (text: string): string => withCaughtFirstArgumentsBlanked(text, readers);

describe("withCaughtFirstArgumentsBlanked", () => {
  it("blanks the first argument of an IFERROR that is, whole, an argument read as a reference", () => {
    const cases: readonly (readonly [string, string])[] = [
      ["IFERROR(X!A1,1)", "IFERROR(    ,1)"],
      [" iferror( X!A1 ,Y!B2) ", " iferror(      ,Y!B2) "],
      ["(IFERROR(F(X!A1,2),3))", "(IFERROR(         ,3))"],
      ["SUM(IFERROR(X!A1,0),RAND())", "SUM(IFERROR(    ,0),RAND())"],
      ['TEXT(SUM( IFERROR(X!A1,0) ),"0")', 'TEXT(SUM( IFERROR(    ,0) ),"0")'],
      ["SUM((IFERROR(X!A1,0)))+1", "SUM((IFERROR(    ,0)))+1"],
      ["IFERROR(IFERROR(X!A1,1),2)", "IFERROR(               ,2)"],
      ["IFERROR(1,IFERROR(X!A1,1))", "IFERROR( ,IFERROR(X!A1,1))"],
    ];
    cases.forEach(([text, expected]) => assert.equal(blanked(text), expected, text));
  });

  it("leaves every other IFERROR as written", () => {
    [
      "",
      "X!A1",
      "IFNA(X!A1,1)",
      "IFERROR(X!A1,1)+0",
      'IFERROR(X!A1,1)&""',
      "IF(TRUE,IFERROR(X!A1,1),1)",
      "LET(x,1,IFERROR(X!A1,x))",
      "SUM(IFERROR(X!A1,1)+1)",
      "IFERROR(IF({1,0},X!A1,1),2)",
      "IFERROR(IF(RAND()<0.5,X!A1,1),2)",
      "SUM(IFERROR(X!A1,RAND()))",
      "IFERROR(,1)",
      'SUM("IFERROR(X!A1,1)")',
      "SUM (IFERROR(X!A1,1))",
    ].forEach((text) => assert.equal(blanked(text), text, text));
  });
});
