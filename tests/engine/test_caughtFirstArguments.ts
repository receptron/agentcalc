// Which references IFERROR's first argument holds, read as caught there, and which stay outside.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { withCaughtFirstArgumentsBlanked } from "../../src/engine/caughtFirstArguments.ts";

const TABLES = ["IF({1,0},X!A1,1)"];
const answersTable = (text: string): boolean => TABLES.includes(text);
const blanked = (text: string): string => withCaughtFirstArgumentsBlanked(text, answersTable);

describe("withCaughtFirstArgumentsBlanked", () => {
  it("blanks the first argument of every IFERROR answering no table, keeping the length", () => {
    const cases: readonly (readonly [string, string])[] = [
      ["IFERROR(X!A1,1)", "IFERROR(    ,1)"],
      ["iferror( X!A1 ,1)", "iferror(      ,1)"],
      ["SUM(IFERROR(X!A1,2),IFERROR(F(1,2),Y!B2))", "SUM(IFERROR(    ,2),IFERROR(      ,Y!B2))"],
      ["IFERROR(IFERROR(X!A1,1),2)", `IFERROR(${" ".repeat("IFERROR(X!A1,1)".length)},2)`],
      ["IFERROR(1/0,3)", "IFERROR(   ,3)"],
    ];
    cases.forEach(([text, expected]) => {
      assert.equal(blanked(text), expected, text);
      assert.equal(blanked(text).length, text.length, text);
    });
  });

  it("leaves any other text as written", () => {
    [
      "",
      "X!A1",
      "IFNA(X!A1,1)",
      "IFERROR(IF({1,0},X!A1,1),2)",
      "IFERROR(,1)",
      'CONCAT("IFERROR(X!A1,1)")',
      "MYIFERROR(X!A1,1)",
      "IFERROR(X!A1",
      "IF(TRUE,X!A1,1)",
    ].forEach((text) => assert.equal(blanked(text), text, text));
  });
});
