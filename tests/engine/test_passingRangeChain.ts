// A chosen answer that is a range chain passing references by its text alone (passingRangeChain.ts): which chains are
// permitted, and the reference a chain passes.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isPassingRangeChain, isPlainCatcher, passedRange, writesChainAsRead } from "../../src/engine/passingRangeChain.ts";
import { passesByText } from "../../src/engine/passingCall.ts";
import "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { takesArgumentCount } from "../../src/engine/functionArity.ts";
import { takesOwnCount } from "../../src/engine/heldDecisions.ts";
import { MAX_BRACKET_DEPTH } from "../../src/engine/drawingFallback.ts";

const DEEP_ENOUGH_TO_EXHAUST_A_RECURSIVE_WALK = 10_000;
/** `SUM(`, `IF(` and the end's own `IF(` around the grouping brackets. */
const BRACKETS_AROUND_THE_GROUPS = 3;

const takes = (name: string, count: number): boolean => {
  const definition = functionRegistry.get(name);
  return definition !== undefined && takesArgumentCount(definition, count) && takesOwnCount(name, count);
};
const passes = passesByText(takes, true);
// A chain the cell's own formula does not write as it is read passes only a catcher or LET.
const passesUnwritten = passesByText(takes, false);

describe("isPlainCatcher", () => {
  it("permits IFERROR or IFNA of a plain cell and a plain reference", () => {
    ["IFERROR(A3,A3)", "IFNA(A3,B1:B2)", "IFERROR(S!A3,S!A4)", "iferror($A$3,A4)", "IFNA('My S'!A3,A1:A1)"].forEach((call) =>
      assert.equal(isPlainCatcher(call), true, call),
    );
  });

  it("declines any other call", () => {
    [
      "IFERROR(1/0,A3)",
      "IFERROR(A3:A4,A3)",
      "IFERROR(A3,1)",
      "IFERROR(A3)",
      "IFERROR(A3,A3,A3)",
      "IFERROR (A3,A3)",
      "IFERROR((A3),A3)",
      "IFERROR(A3,A3)+0",
      "IF(A3,A3)",
      "IFERROR(ATAN2,A3)",
      "IFERROR(A3,XFE1)",
      "",
    ].forEach((call) => assert.equal(isPlainCatcher(call), false, call));
  });
});

describe("isPassingRangeChain", () => {
  it("permits a chain of plain references and passing calls, outer brackets allowed", () => {
    [
      "A1:IFERROR(A3,A3)",
      "IFERROR(A3,A3):A1",
      "A1:IFNA(A3,A4)",
      "A1:LET(x,A3,x)",
      "A1:LET(x,A3,y,x,y)",
      "IFERROR(A1,A1):IFNA(A3,A3)",
      "(A1:IFERROR(A3,A3))",
      " A1 : IFERROR(A3,A3) ",
      "S!A1:IFERROR(S!A3,S!A3)",
    ].forEach((answer) => assert.equal(isPassingRangeChain(answer, passes), true, answer));
  });

  it("declines a chain with any other operand, a plain range, and a call alone", () => {
    [
      "A1:A3",
      "IFERROR(A3,A3)",
      "A1:IFERROR(1/0,A3)",
      "A1:IFERROR(RAND()/0,A3)",
      "A1:LET(x,A3,x+0)",
      "A1:LET(x,1,A3)",
      "A1:(IFERROR(A3,A3))",
      "A1:IFERROR (A3,A3)",
      "A1:IFERROR(A3,A3)+0",
      "A1:5",
      "A1:IFERROR(A3,A3) A2",
      "A1:IFERROR(A3,A3):A2",
      "IFERROR(A1,A1):A2:IFNA(A3,A3)",
      "",
    ].forEach((answer) => assert.equal(isPassingRangeChain(answer, passes), false, answer));
  });

  it("reads LET only through the injected test", () => {
    assert.equal(
      isPassingRangeChain("A1:LET(x,A3,x)", () => false),
      false,
    );
  });
});

describe("isPassingRangeChain with a pick or plain reference call end", () => {
  it("permits a pick deciding by written cells and a plain INDEX, OFFSET or INDIRECT", () => {
    [
      "A1:IF(TRUE,A3)",
      "IF(A1,A3,B3):A1",
      "A1:CHOOSE(2,B1,A3)",
      "A1:INDEX(A1:A5,3)",
      "A1:INDEX(A1:B3,3,1)",
      "A1:OFFSET(A1,2,0)",
      "A1:OFFSET(B1,1,0,2,1)",
      'A1:INDIRECT("A3")',
    ].forEach((answer) => assert.equal(isPassingRangeChain(answer, passes), true, answer));
  });

  it("declines a pick or reference call written any other way", () => {
    [
      "A1:IF(A1=1,A3)",
      "A1:IF(TRUE,A3,B1,B2)",
      "A1:INDEX(A1:A5,1+2)",
      "A1:INDEX(A1:A5,-1)",
      "A1:INDEX(A1:A5)",
      "A1:INDEX (A1:A5,3)",
      "A1:INDEX(A1:A5,3)+0",
      "A1:OFFSET(A1:A2,1,0)",
      "A1:OFFSET(A1,-1,0)",
      "A1:OFFSET(A1)",
      'A1:INDIRECT("A"&3)',
      'A1:INDIRECT("A3",TRUE)',
      'A1:INDIRECT("S!A3")',
      "A1:INDIRECT(B1)",
      "A1:XLOOKUP(1,A1:A3,A1:A3)",
    ].forEach((answer) => assert.equal(isPassingRangeChain(answer, passes), false, answer));
  });

  it("refuses a call given a count its function does not take", () => {
    const refusing = passesByText(() => false, true);
    ["A1:IF(TRUE,A3)", "A1:INDEX(A1:A5,3)", "A1:OFFSET(A1,2,0)", 'A1:INDIRECT("A3")', "A1:LET(x,A3,x)"].forEach((answer) =>
      assert.equal(isPassingRangeChain(answer, refusing), false, answer),
    );
  });
});

describe("a chain not written as it is read", () => {
  it("passes a catcher or LET end only, a pick or reference call end declined", () => {
    ["A1:IFERROR(A3,A3)", "A1:LET(x,A3,x)"].forEach((answer) => assert.equal(isPassingRangeChain(answer, passesUnwritten), true, answer));
    ["A1:IF(TRUE,A3)", "A1:CHOOSE(1,A3)", "A1:INDEX(A1:A5,3)", "A1:OFFSET(A1,2,0)", 'A1:INDIRECT("A3")'].forEach((answer) =>
      assert.equal(isPassingRangeChain(answer, passesUnwritten), false, answer),
    );
  });
});

describe("writesChainAsRead", () => {
  it("finds the chain up to the bracket bound and refuses it past the bound", () => {
    const grouped = (depth: number): string => `=SUM(IF(TRUE,A1:A3,${"(".repeat(depth)}A1:IF(TRUE,A3)${")".repeat(depth)}))`;
    const atBound = MAX_BRACKET_DEPTH - BRACKETS_AROUND_THE_GROUPS;
    assert.equal(writesChainAsRead("A1:IF(TRUE,A3)", grouped(atBound)), true);
    assert.equal(writesChainAsRead("A1:IF(TRUE,A3)", grouped(atBound + 1)), false);
    assert.equal(writesChainAsRead("A1:IF(TRUE,A3)", grouped(DEEP_ENOUGH_TO_EXHAUST_A_RECURSIVE_WALK)), false);
  });

  it("finds the chain as the whole argument the formula writes around its one range beside a call", () => {
    [
      ["A1:IF(true,A3)", "=SUM(IF(TRUE,A1:IF(TRUE,A3),1))"],
      ["(A1:IF(TRUE,A3))", "=SUM(IF(TRUE,(A1:IF(TRUE,A3)),1))"],
      ["A1:IF(TRUE,A3)", "=SUM(IF(TRUE,((A1:IF(TRUE,A3))),1))"],
      ["A1:INDEX(A1:A3,3)", "=sum(if(true,a1:INDEX(a1:a3,3),1))"],
      ["IF(TRUE,A3):A1", "=MAX(IF(TRUE,IF(TRUE,A3):A1,1))"],
      ['A1:INDIRECT("A3")', '=SUM(CHOOSE(1,A1:INDIRECT("A3"),{1,2}))'],
      ["A1:IF(TRUE,A3)", "A1:IF(TRUE,A3)"],
      ["A1:INDEX(A1:A3,3)", "=SUM(IF(TRUE,A1:INDEX(A1:A3,3),S!B1:B2))"],
    ].forEach(([answer = "", formula = ""]) => assert.equal(writesChainAsRead(answer, formula), true, formula));
  });

  it("declines a chain the evaluator rewrote, signed, spaced, or found in a text or beside another such range", () => {
    [
      ["A1:IF(TRUE,A3)", "=SUM(IF(TRUE,A1:IF(TRUE,+A3),1))"],
      ["A1:IF(TRUE,A3)", "=SUM(IF(TRUE,A1:IF(TRUE,@A3),1))"],
      ["A1:IF(TRUE,A3)", "=SUM(LET(XFE1,A3,IF(TRUE,A1:IF(TRUE,XFE1),1)))"],
      ["A1:IF(TRUE,A3)", "=SUM(IF(TRUE,A1 : IF(TRUE,A3),1))"],
      ["A1:IF(TRUE,A3)", '=SUM(IF(TRUE,A1:IF(TRUE,+A3),"Comment (A1:IF(TRUE,A3))"))'],
      ["IF(TRUE,A3):A1", "=SUM(IF(TRUE,+IF(TRUE,A3):A1,1))"],
      ["A1:IF(TRUE,A3)", "=SUM(IF(TRUE,+A1:IF(TRUE,A3),1))"],
      ["A1:IF(TRUE,A3)", "=SUM(IF(TRUE,+(A1:IF(TRUE,A3)),1))"],
      ["A1:IF(TRUE,A3)", "=SUM(IF(TRUE,BA1:IF(TRUE,A3),1))"],
      ["A1:IF(TRUE,A3)", "=SUM(IF(TRUE,S!A1:IF(TRUE,A3),1))"],
      ["A1:IF(TRUE,A3)", "=SUM(IF(TRUE,A1:IF(TRUE,A3):A2,1))"],
      ["A1:IF(TRUE,A3)", "=SUM(IF(TRUE,A1:IF(TRUE,A3),1),A1:IF(TRUE,A3))"],
      ["A1:IF(TRUE,A3)", "=SUM(A1:A3)"],
      ["A1:IF(TRUE,A3)", "=SUM(IF(TRUE,A1:(IF(TRUE,+A3)),A1:IF(TRUE,A3)))"],
      ["A1:IF(TRUE,A3)", "=SUM(IF(TRUE,A1:@IF(TRUE,A3),A1:IF(TRUE,A3)))"],
      ["A1:IF(TRUE,A3)", "=SUM(IF(TRUE,A1: A2,A1:IF(TRUE,A3)))"],
      ["A1:IF(TRUE,A3)", ""],
    ].forEach(([answer = "", formula = ""]) => assert.equal(writesChainAsRead(answer, formula), false, formula));
  });
});

describe("passedRange", () => {
  const resolvedAs =
    (written: string) =>
    (text: string): string => {
      assert.equal(text, "A1:IFERROR(A3,A3)");
      return written;
    };

  it("answers the plain reference the chain resolves to, its brackets left out", () => {
    assert.equal(passedRange("(A1:IFERROR(A3,A3))", passes, resolvedAs("A1:A3")), "A1:A3");
    assert.equal(passedRange("A1:IFERROR(A3,A3)", passes, resolvedAs(" S!A1:A3 ")), "S!A1:A3");
  });

  it("answers null where the resolution writes anything but one reference", () => {
    ["A1:IFERROR(A3,A3)", "A1:#VALUE!", "A1:A3:A2", "#N/A", ""].forEach((written) =>
      assert.equal(passedRange("A1:IFERROR(A3,A3)", passes, resolvedAs(written)), null, written),
    );
  });

  it("never resolves an answer that is no passing chain", () => {
    const refused = (): string => assert.fail("resolved");
    ["A1:A3", "A1:IFERROR(1/0,A3)", "IF(TRUE,A1:IFERROR(A3,A3))"].forEach((answer) => assert.equal(passedRange(answer, passes, refused), null, answer));
  });
});
