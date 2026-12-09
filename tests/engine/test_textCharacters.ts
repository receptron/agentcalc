// The text functions added in #216 — CHAR, CODE, UNICHAR, UNICODE, CLEAN, REPT, TEXTJOIN,
// TEXTBEFORE, TEXTAFTER — were #NAME?. CHAR / CODE follow Windows-1252, as Excel for Windows does,
// and JIS X 0208 past it (tests/engine/test_jisX0208.ts).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  characterOfCode,
  characterOfCodePoint,
  codeOfFirstCharacter,
  codePointOfFirstCharacter,
  repeated,
  withoutControlCharacters,
} from "../../src/engine/functions/text-characters-math.ts";
import { joinedText, textBeside, type DelimiterSearch } from "../../src/engine/functions/text-delimiters-math.ts";
import { CALC_ERROR, NA_ERROR, VALUE_ERROR, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { MAX_TEXT_LENGTH } from "../../src/engine/textLengthCap.ts";
import { valueBelow } from "./formulaAnswers.ts";

/** A text's length; nothing for an error. */
const lengthOf = (answer: string | SpreadsheetError): number | undefined => (typeof answer === "string" ? answer.length : undefined);

describe("characterOfCode / codeOfFirstCharacter (CHAR / CODE)", () => {
  it("numbers ASCII and Latin-1 as Unicode does", () => {
    assert.equal(characterOfCode(65), "A");
    assert.equal(characterOfCode(65.9), "A");
    assert.equal(characterOfCode(233), "é");
    assert.equal(codeOfFirstCharacter("Apple"), 65);
    assert.equal(codeOfFirstCharacter("é"), 233);
  });

  it("reads 128–159 by Windows-1252, both ways", () => {
    assert.equal(characterOfCode(128), "€");
    assert.equal(characterOfCode(150), "–");
    assert.equal(codeOfFirstCharacter("€"), 128);
    assert.equal(codeOfFirstCharacter("—"), 151);
    Array.from({ length: 255 }, (_, i) => i + 1).forEach((code) => {
      const char = characterOfCode(code);
      assert.equal(typeof char === "string" ? codeOfFirstCharacter(char) : char, code, `CODE(CHAR(${code}))`);
    });
  });

  it("is #VALUE! for a code neither table holds or for empty text, and 95 for a character they lack", () => {
    [0, 0.5, 256, -1, Number.NaN].forEach((code) => assert.equal(characterOfCode(code), VALUE_ERROR, String(code)));
    assert.equal(codeOfFirstCharacter(""), VALUE_ERROR);
    assert.equal(codeOfFirstCharacter("한"), 95);
    assert.equal(codeOfFirstCharacter("\u0080"), 95);
    assert.equal(codeOfFirstCharacter("?"), 63);
    // Excel answers NUL by its own code on every target, not as unmappable (formulon text_regex regexreplace_nul_code).
    assert.equal(codeOfFirstCharacter("\u0000"), 0);
  });
});

describe("characterOfCodePoint / codePointOfFirstCharacter (UNICHAR / UNICODE)", () => {
  it("reads any code point, astral ones whole", () => {
    assert.equal(characterOfCodePoint(9731), "☃");
    assert.equal(characterOfCodePoint(0x1f600), "😀");
    assert.equal(codePointOfFirstCharacter("😀x"), 0x1f600);
    assert.equal(codePointOfFirstCharacter("€"), 8364);
  });

  it("is #VALUE! for 0, past U+10FFFF, or empty text, and #N/A for a surrogate", () => {
    [0, 0x110000].forEach((point) => assert.equal(characterOfCodePoint(point), VALUE_ERROR, String(point)));
    [0xd800, 0xdfff].forEach((point) => assert.equal(characterOfCodePoint(point), NA_ERROR, String(point)));
    assert.equal(characterOfCodePoint(0xd7ff), "퟿");
    assert.equal(codePointOfFirstCharacter(""), VALUE_ERROR);
  });
});

describe("withoutControlCharacters / repeated (CLEAN / REPT)", () => {
  it("drops 0–31 and keeps everything from the space on", () => {
    assert.equal(withoutControlCharacters("a\nb\tc\u001fd e\u007f"), "abcd e\u007f");
    assert.equal(withoutControlCharacters(""), "");
  });

  it("repeats a truncated count, up to a cell's length", () => {
    assert.equal(repeated("ab", 2.9), "abab");
    assert.equal(repeated("ab", 0), "");
    assert.equal(lengthOf(repeated("a", MAX_TEXT_LENGTH)), MAX_TEXT_LENGTH);
    assert.equal(repeated("a", MAX_TEXT_LENGTH + 1), VALUE_ERROR);
    assert.equal(repeated("a", -1), VALUE_ERROR);
    assert.equal(repeated("", 1e308), "");
  });
});

describe("joinedText (TEXTJOIN)", () => {
  it("joins with the delimiters in turn, empty pieces kept or left out", () => {
    assert.equal(joinedText([","], true, ["a", "", "c"]), "a,c");
    assert.equal(joinedText([","], false, ["a", "", "c"]), "a,,c");
    assert.equal(joinedText(["-", "+"], true, ["a", "b", "c", "d"]), "a-b+c-d");
    assert.equal(joinedText([], true, ["a", "b"]), "ab");
    assert.equal(joinedText([","], true, []), "");
  });

  it("is #CALC! past a cell's length", () => {
    assert.equal(lengthOf(joinedText([""], true, ["a".repeat(MAX_TEXT_LENGTH)])), MAX_TEXT_LENGTH);
    assert.equal(joinedText([","], true, ["a".repeat(MAX_TEXT_LENGTH), "b"]), CALC_ERROR);
  });
});

const search = (overrides: Partial<DelimiterSearch>): DelimiterSearch => ({
  delimiters: [" "],
  instance: 1,
  instanceGiven: true,
  ignoreCase: false,
  matchEnd: false,
  ...overrides,
});

describe("textBeside (TEXTBEFORE / TEXTAFTER)", () => {
  const text = "Hello World Again";

  it("picks the instance from the start or, negative, from the end", () => {
    assert.equal(textBeside(text, search({}), "before"), "Hello");
    assert.equal(textBeside(text, search({}), "after"), "World Again");
    assert.equal(textBeside(text, search({ instance: 2 }), "after"), "Again");
    assert.equal(textBeside(text, search({ instance: -1 }), "before"), "Hello World");
    assert.equal(textBeside(text, search({ instance: -2 }), "after"), "World Again");
  });

  it("is #N/A, or if_not_found, when the instance is not there", () => {
    assert.equal(textBeside(text, search({ instance: 3 }), "after"), NA_ERROR);
    assert.equal(textBeside(text, search({ delimiters: ["x"] }), "before"), NA_ERROR);
    assert.equal(textBeside(text, search({ delimiters: ["x"] }), "before", "none"), "none");
  });

  it("counts the end of the text as a delimiter with match_end, or its start counting back", () => {
    assert.equal(textBeside(text, search({ instance: 3, matchEnd: true }), "before"), text);
    assert.equal(textBeside(text, search({ instance: 3, matchEnd: true }), "after"), "");
    assert.equal(textBeside(text, search({ instance: -1, matchEnd: true }), "after"), "Again");
    assert.equal(textBeside(text, search({ instance: -3, matchEnd: true }), "before"), "");
    assert.equal(textBeside(text, search({ instance: -3, matchEnd: true }), "after"), text);
    assert.equal(textBeside(text, search({ instance: -4, matchEnd: true }), "after"), NA_ERROR);
    assert.equal(textBeside("abc", search({ delimiters: ["-"], instance: -1, matchEnd: true }), "after"), "abc");
  });

  it("matches without case with match_mode 1, and takes the earliest of several delimiters", () => {
    assert.equal(textBeside(text, search({ delimiters: ["world"] }), "after"), NA_ERROR);
    assert.equal(textBeside(text, search({ delimiters: ["world"], ignoreCase: true }), "after"), " Again");
    assert.equal(textBeside("a-b_c", search({ delimiters: ["_", "-"] }), "before"), "a");
    assert.equal(textBeside("a-b_c", search({ delimiters: ["_", "-"], instance: 2 }), "after"), "c");
  });

  it("searches empty text like any other: no match, or #VALUE! for a written instance", () => {
    assert.equal(textBeside("", search({ delimiters: ["-"], instanceGiven: false }), "after"), NA_ERROR);
    assert.equal(textBeside("", search({ delimiters: ["-"], instanceGiven: false }), "before", "nf"), "nf");
    assert.equal(textBeside("", search({ delimiters: ["-"] }), "before", "nf"), VALUE_ERROR);
    assert.equal(textBeside("", search({ delimiters: [""] }), "after"), "");
    assert.equal(textBeside("", search({ delimiters: ["-"], instance: 0, instanceGiven: false }), "after"), VALUE_ERROR);
  });

  it("is #VALUE! for instance 0, a written one past the text's length, or every delimiter longer than the text", () => {
    assert.equal(textBeside(text, search({ instance: 0 }), "before"), VALUE_ERROR);
    assert.equal(textBeside("ab", search({ instance: 3 }), "before"), VALUE_ERROR);
    assert.equal(textBeside("ab", search({ instance: -3 }), "before"), VALUE_ERROR);
    assert.equal(textBeside("del", search({ delimiters: ["deli"] }), "after", "q"), VALUE_ERROR);
    assert.equal(textBeside("del", search({ delimiters: ["deli", "x"] }), "after", "q"), "q");
    assert.equal(textBeside("del", search({ delimiters: ["deli"], instanceGiven: false }), "after", "q"), "q");
  });

  it("reads an empty delimiter at the start, or at the end counting back", () => {
    assert.equal(textBeside("abc", search({ delimiters: [""] }), "before"), "");
    assert.equal(textBeside("abc", search({ delimiters: [""] }), "after"), "abc");
    assert.equal(textBeside("abc", search({ delimiters: [""], instance: -1 }), "before"), "abc");
    assert.equal(textBeside("a-b", search({ delimiters: ["", "-"] }), "before"), "");
    assert.equal(textBeside("a-b", search({ delimiters: ["-", ""] }), "after"), "a-b");
    assert.equal(textBeside("a-b-c", search({ delimiters: [""], instance: 100 }), "after"), "a-b-c");
    assert.equal(textBeside("a-b-c", search({ delimiters: [""], instance: -100 }), "before"), "a-b-c");
  });
});

describe("the new text functions in a sheet", () => {
  const rows = [["a", "", "c", 1, "=1/0", "x\ny"]];

  it("read cells, blank ones as empty text", () => {
    assert.equal(valueBelow(rows, '=TEXTJOIN(",",TRUE,A1:D1)'), "a,c,1");
    assert.equal(valueBelow(rows, '=TEXTJOIN(",",FALSE,A1:D1)'), "a,,c,1");
    assert.equal(valueBelow(rows, '=TEXTJOIN("",TRUE,{1,2;3,4})'), "1234");
    assert.equal(valueBelow(rows, '=TEXTJOIN({"-","+"},TRUE,"a","b","c")'), "a-b+c");
    assert.equal(valueBelow(rows, "=CLEAN(F1)"), "xy");
    assert.equal(valueBelow(rows, "=REPT(A1,3)"), "aaa");
    assert.equal(valueBelow(rows, '=TEXTBEFORE("a-b-c","-",-1)'), "a-b");
    assert.equal(valueBelow(rows, '=TEXTAFTER("a-b-c","-",,,,"none")'), "b-c");
    assert.equal(valueBelow(rows, '=TEXTBEFORE("a-b","-",1,2)'), "#VALUE!");
    assert.equal(valueBelow(rows, '=TEXTAFTER("a-b","-",1,0,2)'), "#VALUE!");
    assert.equal(valueBelow(rows, `=TEXTJOIN("",TRUE,${Array.from({ length: 252 }, () => '"1"').join(",")})`), "1".repeat(252));
  });

  it("answer an error argument with that error", () => {
    assert.equal(valueBelow(rows, '=TEXTJOIN(",",TRUE,A1:E1)'), "#DIV/0!");
    assert.equal(valueBelow(rows, '=TEXTBEFORE(E1,"x")'), "#DIV/0!");
    assert.equal(valueBelow(rows, "=CODE(E1)"), "#DIV/0!");
    assert.equal(valueBelow(rows, "=CHAR(E1)"), "#DIV/0!");
    assert.equal(valueBelow(rows, '=REPT("a",E1)'), "#DIV/0!");
  });
});
