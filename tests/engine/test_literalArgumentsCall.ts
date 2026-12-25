import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hasLiteralArgumentsOnly } from "../../src/engine/literalArgumentsCall.ts";
import { internalLiterals } from "../../src/engine/stringLiterals.ts";

describe("hasLiteralArgumentsOnly", () => {
  it("is a call whose every argument is a number or logical literal, or left out", () => {
    ["RANDARRAY(1,1)", "RANDARRAY()", " SEQUENCE(1) ", "SEQUENCE(1,1,-2.5,1E3)", "SEQUENCE(2.,.5)", "RANDARRAY(1,1,0,1,TRUE)", "RANDARRAY(1,,1)"].forEach(
      (call) => assert.equal(hasLiteralArgumentsOnly(call), true, call),
    );
  });
  it("refuses text, well formed or not, whatever its quotes", () => {
    ['TEXTSPLIT("a""b",";")', 'TEXTSPLIT("a,b",",")', 'F(")', 'F("a"")', 'TEXTSPLIT("a""b"&A1,";")'].forEach((call) =>
      assert.equal(hasLiteralArgumentsOnly(internalLiterals(call)), false, call),
    );
  });
  it("is no call with a reference, array, name, call or operator in an argument, and no other text", () => {
    [
      "SEQUENCE({2})",
      "SEQUENCE(A2)",
      "SEQUENCE(A1:A2)",
      "SEQUENCE(ROWS(A1))",
      "SEQUENCE(1+1)",
      "SEQUENCE(x)",
      "SEQUENCE(1)+0",
      "1",
      "",
      "SEQUENCE(",
      "(SEQUENCE(1))",
      "SEQUENCE(1.2.3)",
      `SEQUENCE(${"9".repeat(5000)}x)`,
    ].forEach((text) => assert.equal(hasLiteralArgumentsOnly(text), false, text));
  });
});
