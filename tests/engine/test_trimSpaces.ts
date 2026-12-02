// TRIM removes only the space character (32), as Microsoft's TRIM page states (#466): the non-breaking
// space, tabs, the full-width space and line breaks are kept. Rerun with TRIM_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withoutExtraSpaces } from "../../src/engine/functions/text-characters-math.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const NBSP = "\u00a0";

describe("TRIM", () => {
  it("drops spaces at the ends and keeps one of each run inside", () => {
    assert.equal(formulaValue('=TRIM("  a   b  ")'), "a b");
    assert.equal(formulaValue('=TRIM("   ")'), "");
  });

  it("keeps the non-breaking space, a tab and the full-width space", () => {
    assert.equal(formulaValue('=LEN(TRIM(CHAR(160)&"a"&CHAR(160)))'), 3);
    assert.equal(formulaValue('=LEN(TRIM(CHAR(9)&"a"))'), 2);
    assert.equal(formulaValue('=LEN(TRIM(UNICHAR(12288)&"a"))'), 2);
    assert.equal(formulaValue("=CODE(TRIM(CHAR(160)))"), 160);
  });

  it("keeps line breaks as they are, two in a row included", () => {
    assert.equal(formulaValue('=LEN(TRIM("a"&CHAR(10)&CHAR(10)&"b"))'), 4);
    assert.equal(formulaValue('=CODE(MID(TRIM("a"&CHAR(10)&"b"),2,1))'), 10);
  });

  it("reads a number, a logical value, an empty cell and an error as before", () => {
    assert.equal(formulaValue("=TRIM(-1.5)"), "-1.5");
    assert.equal(formulaValue("=TRIM(TRUE)"), "TRUE");
    assert.equal(formulaValue('=TRIM(B1)&"|"'), "|");
    assert.equal(formulaValue("=TRIM(1/0)"), "#DIV/0!");
  });

  it("keeps characters outside the basic plane whole", () => {
    assert.equal(formulaValue('=TRIM(" \u{1F600}  \u{1F600} ")'), "\u{1F600} \u{1F600}");
  });

  it("answers each element of a range", () => {
    assert.deepEqual(spilledBeside("=TRIM(A1:A2)", [[" a  b "], [`${NBSP}c `]]), [["a b"], [`${NBSP}c`]]);
  });

  it("drops spaces beside other whitespace, and keeps the whitespace", () => {
    assert.equal(withoutExtraSpaces("   a\t  b \n"), "  a\t b \n");
  });
});

const baseSeed = Number(process.env.TRIM_SEED ?? Date.now() % 1_000_000);
const PIECES = [" ", " ", "  ", "a", "bc", " ", "\t", "\n", "　", "é"];
const PIECES_PER_TEXT = 8;

/** The rule written as characters, independently of the split-and-join the code uses. */
function expectedTrim(text: string): string {
  const kept = Array.from(text).filter((char, index, chars) => char !== " " || (index > 0 && chars[index - 1] !== " "));
  const joined = kept.join("");
  const start = joined.startsWith(" ") ? 1 : 0;
  const end = joined.endsWith(" ") && joined.length > start ? joined.length - 1 : joined.length;
  return joined.slice(start, end);
}

describe(`TRIM over generated texts (seed ${baseSeed})`, () => {
  it("removes exactly the extra spaces and keeps every other character", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 300 }).forEach(() => {
      const text = Array.from({ length: 1 + Math.floor(random() * PIECES_PER_TEXT) }, () => pick(random, PIECES)).join("");
      assert.equal(withoutExtraSpaces(text), expectedTrim(text), `seed ${baseSeed}: ${JSON.stringify(text)}`);
    });
  });
});
