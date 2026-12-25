// A drawn choosing call beside `:` is read ahead only where its range is read: not inside a call refused before its
// arguments are read, and not after an operand that already decides the range (unreadRangeEnd.ts).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { rangeEndUnread, type ReadsArguments } from "../../src/engine/unreadRangeEnd.ts";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const SCRIPT = [0.3, 0.8, 0.1];
const CHOICE = "IF(RAND()>2,A1,A2)";

describe("a drawn choice ending a range that is never read", () => {
  it("is not drawn, so the cell's next draw is the first", () => {
    [
      `IFERROR(PI(${CHOICE}:A3),0)+RAND()`,
      `IFERROR(BOGUS(${CHOICE}:A3),0)+RAND()`,
      `IFERROR(SUM(#N/A:${CHOICE}),0)+RAND()`,
      `IFERROR(SUM(5:${CHOICE}),0)+RAND()`,
      `IFERROR(ABS(${CHOICE}:A3,1),0)+RAND()`,
      `IFERROR(PI(IFERROR(RAND()/0,A1):A3),0)+RAND()`,
    ].forEach((formula) =>
      assert.deepEqual(
        withScriptedDraws(SCRIPT, () => answer(`=${formula}`)),
        { answer: 0.3, draws: 1 },
        formula,
      ),
    );
  });

  it("is still drawn first where its range is read", () => {
    [`IFERROR(SUM(${CHOICE}:A3),0)+RAND()`, `IFERROR(SUM(A1:${CHOICE}),0)+RAND()`, `IFERROR(SUM(${CHOICE}:#N/A),0)+RAND()`].forEach((formula) =>
      assert.equal(withScriptedDraws(SCRIPT, () => answer(`=${formula}`)).draws, 2, formula),
    );
  });

  it("answers as main does where its range is read: an empty place the function drops, a calculation, a signed group, an intersection, a reference call anywhere in the formula", () => {
    const READ_CHOICE = "IF(RAND()>0.5,A1,A2)";
    const cases: [string, { answer: unknown; draws: number }][] = [
      [`SUM(ABS(${READ_CHOICE}:A3,))+RAND()`, { answer: 32.8, draws: 2 }],
      [`IFERROR(SUM(ABS(${CHOICE}:A3,)),0)+RAND()`, { answer: 32.8, draws: 2 }],
      [`SUM(A1:(SUM(${READ_CHOICE}:A3)+1))+RAND()`, { answer: "#VALUE!", draws: 1 }],
      ["COUNTA((+A1:A2):IF(TRUE,A2,A1))", { answer: 2, draws: 0 }],
      ["COUNTA(A2 (IF(TRUE,A2,A1):A3))", { answer: 2, draws: 0 }],
      ["COUNT(OFFSET(IF(TRUE,A2,A1):A3))", { answer: 0, draws: 0 }],
      ["COUNT(OFFSET(5:IF(TRUE,A2,A1),0,0))", { answer: 0, draws: 0 }],
      ["COUNT(OFFSET(PI(IF(TRUE,A2,A1):A3)))", { answer: 0, draws: 0 }],
      ["COUNT(BOGUS(IF(TRUE,A2,A1):A3),A1:OFFSET(A1,1,0))", { answer: 2, draws: 0 }],
      ["COUNT(BOGUS(IF(TRUE,A2,A1):A3),INDEX(A1:A2,1):A2)", { answer: 2, draws: 0 }],
      [`COUNT(5:${READ_CHOICE}:A3,A1:OFFSET(A1,1,0))+RAND()`, { answer: 2.8, draws: 2 }],
    ];
    cases.forEach(([formula, expected]) =>
      assert.deepEqual(
        withScriptedDraws(SCRIPT, () => answer(`=${formula}`)),
        expected,
        formula,
      ),
    );
  });
});

const READS: ReadsArguments = (name, writtenArgs) => !(name === "BOGUS" || (name === "PI" && writtenArgs.length > 0));
const endAt = (text: string): number => text.indexOf("C");

describe("rangeEndUnread", () => {
  it("is true inside a refused call or after a deciding operand", () => {
    ["PI(C:A3)", "BOGUS(C:A3)", "SUM(BOGUS(C:A3))", "SUM(#N/A:C)", "SUM(5:C)", "SUM(A1:5:C)", 'SUM("a":C)', "𠮷!A1+PI(C:A3)"].forEach((text) =>
      assert.equal(rangeEndUnread(text, endAt(text), READS), true, text),
    );
  });

  it("is false where the range is read, and for a form it does not permit (left to #757)", () => {
    [
      "SUM(C:A3)",
      "SUM(A1:C)",
      "SUM(C:#N/A)",
      "SUM(C:5)",
      "PI()+SUM(C:A3)",
      "SUM(A1:B1:C)",
      "A1:(SUM(C:A3)+1)",
      "𠮷!A1+SUM(C:A3)",
      "BOGUS (C:A3)",
      "税BOGUS(C:A3)",
      "Sheet1!BOGUS(C:A3)",
      "SUM((1+1):C)",
      "SUM((+A1:A2):C)",
      "C:A3",
      "",
    ].forEach((text) => assert.equal(rangeEndUnread(text, Math.max(0, endAt(text)), READS), false, text));
  });
});
