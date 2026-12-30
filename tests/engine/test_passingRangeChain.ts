// A chosen answer that is a range chain passing references by its text alone (passingRangeChain.ts): which chains are
// permitted, which choosing calls the registry reads as answering a table for one, and the reference a chain passes.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answersCatcherChain, isPassingRangeChain, isPlainCatcher, passedRange } from "../../src/engine/passingRangeChain.ts";
import { passesByText } from "../../src/engine/passingCall.ts";
import { functionRegistry } from "../../src/engine/registry.ts";

const LET_MOST_ARGUMENTS = functionRegistry.get("LET")?.maxArgs ?? 0;
const passes = passesByText((count) => count <= LET_MOST_ARGUMENTS);
// IF's deciding place, as the registry has it.
const IF_DECIDING = [0];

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
      "A1:IF(TRUE,A3)",
      "A1:INDEX(A1:A5,3)",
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

describe("answersCatcherChain", () => {
  it("holds for a chain of plain catchers in an answering place, no other call written", () => {
    [
      ["TRUE", "A1:IFERROR(A3,A3)", "1"],
      ["A1=1", "1", "IFNA(A3,A3):A1"],
      ["FALSE", "A1:IFERROR(A3,A3)"],
      ['"x"="x"', "A1:IFERROR(A3,A3)", "A1:IFNA(A3,A4)"],
    ].forEach((args) => assert.equal(answersCatcherChain(args, IF_DECIDING), true, args.join(",")));
  });

  it("fails for a chain in the deciding place, a LET chain, a chain naming a sheet, a drawn or calculated decider, and any other call", () => {
    [
      ["A1:IFERROR(A3,A3)", "1", "2"],
      ["TRUE", "A1:LET(x,A3,x)", "1"],
      ["RAND()<2", "A1:IFERROR(A3,A3)", "1"],
      ["ISNUMBER(A1)", "A1:IFERROR(A3,A3)", "1"],
      ["TRUE", "A1:IFERROR(A3,A3)", "SUM(A1)"],
      ["TRUE (", "A1:IFERROR(A3,A3)", "1"],
      ["TRUE", "A1:A3", "1"],
      ["TRUE", "A1:IFERROR(1/0,A3)", "1"],
      ["TRUE", "S!A1:IFERROR(A3,A3)", "1"],
      ["TRUE", "A1:IFERROR(A3,XX!A1)", "1"],
    ].forEach((args) => assert.equal(answersCatcherChain(args, IF_DECIDING), false, args.join(",")));
  });

  it("does not count a call written in a text", () => {
    assert.equal(answersCatcherChain(['"RAND()"="x"', "A1:IFERROR(A3,A3)"], IF_DECIDING), true);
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
