// TRIM removes the space (32) and, as ja-JP Excel does, the full-width space U+3000: runs of them at the ends
// go, a run inside shrinks to its first character. The non-breaking space, tabs and line breaks are kept
// (#466). Rerun with TRIM_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withoutExtraSpaces } from "../../src/engine/trimSpaces.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const NBSP = "\u00a0";

describe("TRIM", () => {
  it("drops spaces at the ends and keeps one of each run inside", () => {
    assert.equal(formulaValue('=TRIM("  a   b  ")'), "a b");
    assert.equal(formulaValue('=TRIM("   ")'), "");
  });

  it("keeps the non-breaking space and a tab", () => {
    assert.equal(formulaValue('=LEN(TRIM(CHAR(160)&"a"&CHAR(160)))'), 3);
    assert.equal(formulaValue('=LEN(TRIM(CHAR(9)&"a"))'), 2);
    assert.equal(formulaValue("=CODE(TRIM(CHAR(160)))"), 160);
  });

  it("reads the full-width space as a space, as Mac and Win ja-JP Excel record", () => {
    assert.equal(formulaValue('=TRIM("　a　")'), "a");
    assert.equal(formulaValue('=LEN(TRIM("a　　b"))'), 3);
    assert.equal(formulaValue('=TRIM("a　　b")'), "a　b");
    assert.equal(formulaValue('=LEN(TRIM("a 　 b"))'), 3);
    assert.equal(formulaValue('=TRIM("　 a")'), "a");
    assert.equal(formulaValue('=TRIM("　　　")'), "");
    assert.equal(formulaValue('=TRIM("あ　い")'), "あ　い");
  });

  it("shrinks a mixed run to its first character, as recorded", () => {
    assert.equal(formulaValue('=UNICODE(MID(TRIM("a 　b"), 2, 1))'), 32);
    assert.equal(formulaValue('=UNICODE(MID(TRIM("a　 b"), 2, 1))'), 12288);
    assert.equal(formulaValue('=UNICODE(MID(TRIM("a 　 b"), 2, 1))'), 32);
    assert.equal(formulaValue('=UNICODE(MID(TRIM("a　　b"), 2, 1))'), 12288);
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
    assert.equal(withoutExtraSpaces("\u00a0\u3000 a\u3000\n"), "\u00a0\u3000a\u3000\n");
  });

  it("answers empty text and text of other characters unchanged, and a space alone as empty", () => {
    assert.equal(withoutExtraSpaces(""), "");
    assert.equal(withoutExtraSpaces("abc"), "abc");
    assert.equal(withoutExtraSpaces(" "), "");
    assert.equal(withoutExtraSpaces("\u3000"), "");
  });
});

const baseSeed = Number(process.env["TRIM_SEED"] ?? Date.now() % 1_000_000);
const PIECES = [" ", " ", "  ", "a", "bc", " ", "\t", "\n", "　", "　　", " ", "é"];
const PIECES_PER_TEXT = 8;

const isSpace = (char: string | undefined): boolean => char === " " || char === "\u3000";

/** The rule written character by character, independently of the regular expression the code uses. */
function expectedTrim(text: string): string {
  const chars = Array.from(text);
  const firstKept = chars.findIndex((char) => !isSpace(char));
  if (firstKept < 0) return "";
  const lastKept = chars.findLastIndex((char) => !isSpace(char));
  const inside = chars.slice(firstKept, lastKept + 1);
  return inside.filter((char, index) => !isSpace(char) || !isSpace(inside[index - 1])).join("");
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
