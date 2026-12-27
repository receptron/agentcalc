// Which reader arguments are an IFERROR catching a missing sheet in its first argument, and which stay as written.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { withCaughtFirstArgumentDropped } from "../../src/engine/caughtFirstArguments.ts";

const readers = {
  answersTable: (text: string): boolean => text.includes("{"),
  answersAlike: (text: string): boolean => !/RAND\(/i.test(text),
};
const dropped = (text: string): string => withCaughtFirstArgumentDropped(text, readers);

describe("withCaughtFirstArgumentDropped", () => {
  it("drops the first argument of a whole IFERROR answering alike, its first answering no table", () => {
    const cases: readonly (readonly [string, string])[] = [
      ["IFERROR(X!A1,1)", "IFERROR(,1)"],
      [" iferror( X!A1 ,Y!B2) ", "IFERROR(,Y!B2)"],
      ["IFERROR(IFERROR(X!A1,1),2)", "IFERROR(,2)"],
      ["(IFERROR(F(X!A1,2),3))", "IFERROR(,3)"],
    ];
    cases.forEach(([text, expected]) => assert.equal(dropped(text), expected, text));
  });

  it("leaves any other argument as written", () => {
    [
      "",
      "X!A1",
      "IFNA(X!A1,1)",
      "IFERROR(X!A1,1)+0",
      'IFERROR(X!A1,1)&""',
      "SUM(IFERROR(X!A1,1))",
      "IFERROR(IF({1,0},X!A1,1),2)",
      "IFERROR(IF(RAND()<0.5,X!A1,1),2)",
      "IFERROR(X!A1,RAND())",
      "IFERROR(,1)",
      "MYIFERROR(X!A1,1)",
    ].forEach((text) => assert.equal(dropped(text), text, text));
  });
});
