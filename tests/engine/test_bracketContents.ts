// What stands inside `[…]` (a table's column names, a workbook's name) follows its own spelling, so the
// formula's operand, bracket and quote rules read the formula with it taken out.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withBracketContentsEmptied } from "../../src/engine/bracketContents.ts";

describe("withBracketContentsEmptied", () => {
  it("empties each top-level bracket, nested brackets and escapes included", () => {
    assert.equal(withBracketContentsEmptied("T[Col 1]"), "T[]");
    assert.equal(withBracketContentsEmptied("SUM(T[@[Q'''#1]])+1"), "SUM(T[])+1");
    assert.equal(withBracketContentsEmptied('T[[#Headers],[Col 1]]&T[a"b]'), "T[]&T[]");
    assert.equal(withBracketContentsEmptied("[Book1]Sheet1!A1"), "[]Sheet1!A1");
  });
  it("leaves a bracket inside quoted text or a sheet name alone", () => {
    assert.equal(withBracketContentsEmptied('"[a b]"&T[x]'), '"[a b]"&T[]');
    assert.equal(withBracketContentsEmptied("'[My] Sheet'!A1"), "'[My] Sheet'!A1");
    assert.equal(withBracketContentsEmptied('"a""[b"&T[x]'), '"a""[b"&T[]');
  });
  it("leaves a formula without brackets, an unclosed bracket and the empty formula as they are", () => {
    assert.equal(withBracketContentsEmptied("A1 B1"), "A1 B1");
    assert.equal(withBracketContentsEmptied("T[Col"), "T[Col");
    assert.equal(withBracketContentsEmptied('"abc'), '"abc');
    assert.equal(withBracketContentsEmptied(""), "");
  });
});
