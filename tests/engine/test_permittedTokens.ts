import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { writesOnlyPermittedTokens } from "../../src/engine/permittedTokens.ts";
import { blankedLiterals } from "../../src/engine/percentOperator.ts";

const permits = (text: string, localNames = false): boolean => writesOnlyPermittedTokens(blankedLiterals(text), localNames);

describe("writesOnlyPermittedTokens", () => {
  it("permits calls, logical words, numbers, strings and operators", () => {
    ["", " ", 'IF(TRUE,"2")', 'ABS(-1.5)&""', "NOT(false)", "{1;2}*3", "1+2^3%", 'UPPER("a B2 $x [y]")', "GCD(1,)"].forEach((text) =>
      assert.equal(permits(text), true, text),
    );
  });

  it("permits a local name of letters alone only where asked", () => {
    assert.equal(permits("LET(x,1,x)", true), true);
    assert.equal(permits("LET(x,1,x)"), false);
    assert.equal(permits("ABS (1)"), false);
    ['""INDIRECT("B2")', '"x"ABS(1)', '""TRUE'].forEach((text) => assert.equal(permits(text, true), false, text));
    ["LET(x1,1,x1)", "LET(R,1,R)", "LET(c,1,c)", "LET(rc,1,rc)"].forEach((text) => assert.equal(permits(text, true), false, text));
  });

  it("turns away a fragment the name scan skips, a reference sign or an unknown character", () => {
    ["A1", "1B2", "1.B2", "1$B$2", ".1B2", ".B2", "$$B2", "TRUE$B2", "[B2]", "1E5", "1.", "S!A1", "A1:A2", "B2#", "@x", "'S'", "\u{20BB7}(1)"].forEach((text) =>
      assert.equal(permits(text, true), false, text),
    );
  });
});
