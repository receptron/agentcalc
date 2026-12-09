// FIND and SEARCH (#306): SEARCH reads the wildcards `?`, `*` and `~` as Microsoft's page says, and
// both take a start_num only inside the text. The generated check: with no wildcard, SEARCH is FIND
// on lower-cased text, and FIND is indexOf. Rerun with FINDSEARCH_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { locateSubstring } from "../../src/engine/functions/text.ts";
import { VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const SEARCH = { caseInsensitive: true };
const FIND = { caseInsensitive: false };

describe("SEARCH wildcards", () => {
  it("answers Microsoft's examples", () => {
    assert.equal(formulaValue('=SEARCH("e","Statements",6)'), 7);
    assert.equal(formulaValue('=SEARCH("margin","Profit Margin")'), 8);
  });

  it("reads ? as one character and * as any run", () => {
    assert.equal(locateSubstring("?a*", "xbab", 0, SEARCH), 2);
    assert.equal(locateSubstring("b?", "abc", 0, SEARCH), 2);
    assert.equal(locateSubstring("a*c", "xxabbc", 0, SEARCH), 3);
    assert.equal(locateSubstring("*", "abc", 0, SEARCH), 1);
    assert.equal(locateSubstring("a?c", "a\nc", 0, SEARCH), 1);
  });

  it("reads ~ before any character as that character, and a ~ ending the pattern as nothing (recorded by Excel)", () => {
    assert.equal(locateSubstring("~*", "a*b", 0, SEARCH), 2);
    assert.equal(locateSubstring("~?", "a?b", 0, SEARCH), 2);
    assert.equal(locateSubstring("~~", "a~b", 0, SEARCH), 2);
    assert.equal(locateSubstring("~a", "x~ay", 0, SEARCH), 3);
    assert.equal(locateSubstring("~~a", "x~ay", 0, SEARCH), 2);
    assert.equal(locateSubstring("a~", "xa~", 0, SEARCH), 2);
    assert.equal(locateSubstring("~d", "My dear", 0, SEARCH), 4);
    assert.equal(locateSubstring("~", "Hello", 0, SEARCH), 1);
    assert.equal(locateSubstring("~~*", "Ho*la", 0, SEARCH), VALUE_ERROR);
  });

  it("leaves FIND literal", () => {
    assert.equal(locateSubstring("?", "a?b", 0, FIND), 2);
    assert.equal(formulaValue('=FIND("b?","abc")'), "#VALUE!");
  });
});

describe("start_num", () => {
  it("is #VALUE! below 1 or past the end of the text", () => {
    assert.equal(formulaValue('=FIND("a","abc",0)'), "#VALUE!");
    assert.equal(formulaValue('=FIND("","abc",5)'), "#VALUE!");
    assert.equal(formulaValue('=SEARCH("","abc",4)'), 4);
    assert.equal(formulaValue('=SEARCH("","abc",5)'), "#VALUE!");
    assert.equal(formulaValue('=FIND("c","abc",4)'), "#VALUE!");
    assert.equal(formulaValue('=FIND("a","abc","x")'), "#VALUE!");
    // start_num counts characters, a pair as one, so 2 is past the end of "😀".
    assert.equal(formulaValue('=SEARCH("?","😀",2)'), "#VALUE!");
    assert.equal(formulaValue('=SEARCH("?","a😀",2)'), 2);
  });

  it("is truncated, and an empty find_text matches at it", () => {
    assert.equal(formulaValue('=FIND("c","abc",3.9)'), 3);
    assert.equal(formulaValue('=FIND("","abc",2)'), 2);
    assert.equal(formulaValue('=FIND("","")'), 1);
    assert.equal(formulaValue('=SEARCH("*","")'), "#VALUE!");
    assert.equal(formulaValue('=SEARCH("","")'), 1);
  });
});

const baseSeed = Number(process.env["FINDSEARCH_SEED"] ?? Date.now() % 1_000_000);
const LETTERS = ["a", "b", "A", "B", "é", "É", " "];

describe(`without wildcards (seed ${baseSeed})`, () => {
  it("FIND is indexOf and SEARCH is FIND on lower-cased text", () => {
    const random = seededRandom(baseSeed);
    const text = (max: number): string =>
      Array.from({ length: Math.floor(random() * max) }, () => LETTERS[Math.floor(random() * LETTERS.length)] ?? "a").join("");
    Array.from({ length: 2000 }).forEach(() => {
      const [find, within] = [text(3), text(8)];
      const start = Math.floor(random() * Math.max(within.length, 1));
      const literal = within.indexOf(find, start);
      assert.equal(locateSubstring(find, within, start, FIND), literal === -1 ? VALUE_ERROR : literal + 1, `seed ${baseSeed}: ${find} in ${within}`);
      assert.equal(
        locateSubstring(find, within, start, SEARCH),
        locateSubstring(find.toLowerCase(), within.toLowerCase(), start, FIND),
        `seed ${baseSeed}: ${find} in ${within}`,
      );
    });
  });
});
