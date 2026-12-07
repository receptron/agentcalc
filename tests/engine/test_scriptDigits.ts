// The digits of other scripts VALUE and NUMBERVALUE read as ASCII digits: Arabic-Indic, Thai and
// Ethiopic, each run's ends included and the characters beside them left alone.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { asciiDigits } from "../../src/engine/scriptDigits.ts";

const run = (first: number, count: number): string => String.fromCodePoint(...Array.from({ length: count }, (_, offset) => first + offset));

describe("asciiDigits", () => {
  it("reads Arabic-Indic and Thai digits from zero, Ethiopic from one", () => {
    assert.equal(asciiDigits(run(0x0660, 10)), "0123456789");
    assert.equal(asciiDigits(run(0x0e50, 10)), "0123456789");
    assert.equal(asciiDigits(run(0x1369, 9)), "123456789");
    assert.equal(asciiDigits("١٢٣.٥"), "123.5");
    assert.equal(asciiDigits("1:٣٠"), "1:30");
  });

  it("leaves every other character as it is", () => {
    const beside = [0x065f, 0x066a, 0x06f0, 0x0e4f, 0x0e5a, 0x1368, 0x1372, 0x07c1, 0xff11, 0x0966];
    beside.forEach((codePoint) => assert.equal(asciiDigits(String.fromCodePoint(codePoint)), String.fromCodePoint(codePoint), codePoint.toString(16)));
    ["", "abc", "12.5%", "𝟙", "\u{1F600}", "a\u0000b"].forEach((text) => assert.equal(asciiDigits(text), text, text));
  });
});
