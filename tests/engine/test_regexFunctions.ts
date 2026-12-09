// REGEXTEST, REGEXEXTRACT and REGEXREPLACE: each mode and argument rule, the pattern subset, element by
// element over a range, and properties that hold for any text. Rerun a generated case with
// REGEX_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { compiledPattern, regexReplace } from "../../src/engine/functions/regex-math.ts";
import { formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const ROWS = [["abc-123"], ["Sonia Rees, Tom Lee"], [42], [""]];

describe("REGEXTEST", () => {
  it("answers whether the text matches, with case unless case_sensitivity is 1", () => {
    assert.equal(valueBelow(ROWS, '=REGEXTEST(A1,"[0-9]+")'), true);
    assert.equal(valueBelow(ROWS, '=REGEXTEST(A1,"^[A-Z]")'), false);
    assert.equal(valueBelow(ROWS, '=REGEXTEST(A1,"^[A-Z]",1)'), true);
    assert.equal(valueBelow(ROWS, '=REGEXTEST(A1,"(?i)^ABC")'), true);
  });

  it("reads a number as its text and a blank cell as empty text", () => {
    assert.equal(valueBelow(ROWS, '=REGEXTEST(A3,"^42$")'), true);
    assert.equal(valueBelow(ROWS, '=REGEXTEST(A4,"^$")'), true);
  });

  it("gives #VALUE! for a pattern that is not one and a case_sensitivity other than 0 or 1, and an argument's error", () => {
    [
      '=REGEXTEST("a","[")',
      '=REGEXTEST("a","a",2)',
      '=REGEXTEST("A","a",0.5)',
      '=REGEXTEST("A","a",1.5)',
      '=REGEXEXTRACT("a","a",1.5)',
      '=REGEXTEST("a","a++")',
      '=REGEXTEST("a","(?>a)")',
    ].forEach((formula) => assert.equal(formulaValue(formula), "#VALUE!", formula));
    assert.equal(formulaValue('=REGEXTEST(1/0,"a")'), "#DIV/0!");
  });
});

describe("REGEXEXTRACT", () => {
  it("answers the first match, every match as a row, or the first match's groups as a row", () => {
    assert.equal(valueBelow(ROWS, '=REGEXEXTRACT(A1,"[0-9]+")'), "123");
    assert.deepEqual(spilledBeside('=REGEXEXTRACT(A2,"[A-Z][a-z]+",1)', ROWS), [["Sonia", "Rees", "Tom", "Lee"]]);
    assert.deepEqual(spilledBeside('=REGEXEXTRACT(A2,"([A-Z][a-z]+) ([A-Z][a-z]+)",2)', ROWS), [["Sonia", "Rees"]]);
    assert.equal(valueBelow(ROWS, '=REGEXEXTRACT(A1,"(?P<digits>\\d+)")'), "123");
  });

  it("reads PCRE2's anchors, hex escapes and escaped symbols, and refuses an unknown escape", () => {
    assert.equal(formulaValue('=REGEXTEST("ba","\\Aa")'), false);
    assert.equal(formulaValue('=REGEXTEST("ab","\\Aa")'), true);
    assert.equal(formulaValue('=REGEXTEST("ab"&CHAR(10),"b\\Z")'), true);
    assert.equal(formulaValue('=REGEXTEST("ab"&CHAR(10),"b\\z")'), false);
    assert.equal(formulaValue('=REGEXEXTRACT("A","\\x{41}")'), "A");
    assert.equal(formulaValue('=REGEXEXTRACT("a-1","\\-\\d")'), "-1");
    assert.equal(formulaValue('=REGEXEXTRACT("x\\y","\\\\")'), "\\");
    ['=REGEXTEST("q","\\q")', '=REGEXTEST("A","[\\A]")', '=REGEXTEST("a","a\\")'].forEach((formula) => assert.equal(formulaValue(formula), "#VALUE!", formula));
  });

  it("reads a ] written first in a class as the character, as PCRE2 does", () => {
    assert.equal(formulaValue('=REGEXTEST("]","[]]")'), true);
    assert.equal(formulaValue('=REGEXTEST("a","[]a]")'), true);
    assert.equal(formulaValue('=REGEXTEST("a","[^]]")'), true);
    assert.equal(formulaValue('=REGEXTEST("]","[^]]")'), false);
    assert.equal(formulaValue('=REGEXEXTRACT("x^y","[\\^]")'), "^");
  });

  it("reads (?P< as a named group only where it opens one, not inside a class or after a backslash", () => {
    assert.equal(formulaValue('=REGEXEXTRACT("P","[(?P<]")'), "P");
    assert.equal(formulaValue('=REGEXEXTRACT("x(?P<y","\\(\\?P<")'), "(?P<");
    assert.equal(formulaValue('=REGEXREPLACE("ab","(?P<first>a)","${first}!")'), "a!b");
  });

  it("gives #N/A when nothing matches or groups are asked of a pattern without any, #VALUE! for another return_mode", () => {
    assert.equal(formulaValue('=REGEXEXTRACT("abc","z")'), "#N/A");
    assert.equal(formulaValue('=REGEXEXTRACT("abc","b",2)'), "#N/A");
    assert.equal(formulaValue('=REGEXEXTRACT("abc","b",3)'), "#VALUE!");
  });
});

describe("REGEXREPLACE", () => {
  it("replaces every match, the nth, or the nth from the end", () => {
    assert.equal(formulaValue('=REGEXREPLACE("abc-123","[0-9]","#")'), "abc-###");
    assert.equal(formulaValue('=REGEXREPLACE("abc-123","[0-9]","#",2)'), "abc-1#3");
    assert.equal(formulaValue('=REGEXREPLACE("abc-123","[0-9]","#",-1)'), "abc-12#");
    assert.equal(formulaValue('=REGEXREPLACE("abc-123","[0-9]","#",9)'), "abc-123");
  });

  it("reads groups, names, the whole match and $$ in the replacement", () => {
    assert.equal(formulaValue('=REGEXREPLACE("abc-123","([a-z]+)-(\\d+)","$2:$1 $$ $0")'), "123:abc $ abc-123");
    assert.equal(formulaValue('=REGEXREPLACE("abc-123","(?<w>[a-z]+)","${w}!")'), "abc!-123");
    assert.equal(formulaValue('=REGEXREPLACE("abc-123","(\\d)","[\\1|$`|$\'|$&]",1)'), "abc-[1|abc-|23|1]23");
    assert.equal(formulaValue('=REGEXREPLACE("ab","(?P<x>a)","\\U$x\\E")'), "Ab");
  });

  it("gives #VALUE! for a token it does not read or a group the pattern lacks, once a match is replaced", () => {
    assert.equal(formulaValue('=REGEXREPLACE("abc","(b)","$2")'), "#VALUE!");
    assert.equal(formulaValue('=REGEXREPLACE("abc","b","\\q")'), "#VALUE!");
    assert.equal(formulaValue('=REGEXREPLACE("abc","z","$2")'), "abc");
    assert.equal(formulaValue('=REGEXREPLACE("abc","b","$2",2)'), "abc");
  });

  it("deletes the matches given an empty replacement, written last or in the middle", () => {
    assert.equal(formulaValue('=REGEXREPLACE("abc-123","[0-9]",)'), "abc-");
    assert.equal(formulaValue('=REGEXREPLACE("abc-123","[0-9]",,2)'), "abc-13");
  });

  it("takes a whole character in Unicode text", () => {
    assert.equal(formulaValue('=REGEXREPLACE("😀a","^.","x")'), "xa");
  });
});

describe("over a range", () => {
  it("answers element by element", () => {
    assert.deepEqual(spilledBeside('=REGEXREPLACE(A1:A2,"[aeiou]","")', ROWS), [["bc-123"], ["Sn Rs, Tm L"]]);
    assert.deepEqual(spilledBeside('=REGEXTEST({"a","B"},"[a-z]")', [[""]]), [[true, false]]);
  });

  it("answers each text's first match or group where a mode answers a table, as TEXTSPLIT over a range does", () => {
    const texts = [["abc"], ["def"]];
    assert.deepEqual(spilledBeside('=REGEXEXTRACT(A1:A2,"[a-z]",1)', texts), [["a"], ["d"]]);
    assert.deepEqual(spilledBeside('=REGEXEXTRACT(A1:A2,"([a-z])([a-z])",2)', texts), [["a"], ["d"]]);
  });
});

const baseSeed = Number(process.env["REGEX_SEED"] ?? Date.now() % 1_000_000);
const CASES = 200;
const ALPHABET = "ab.-";
const randomText = (random: () => number, longest: number): string =>
  Array.from({ length: Math.floor(random() * longest) }, () => ALPHABET[Math.floor(random() * ALPHABET.length)] ?? "a").join("");
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");

describe(`for generated text (seed ${baseSeed})`, () => {
  it("a literal pattern replaces as SUBSTITUTE does, every occurrence and the nth", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const [text, find] = [randomText(random, 10), randomText(random, 3) || "a"];
      const pattern = compiledPattern(escaped(find), false);
      assert.ok(pattern, find);
      const nth = 1 + Math.floor(random() * 3);
      const expected = text.split(find).reduce((built, piece, index) => (index === 0 ? piece : `${built}${index === nth ? "X" : find}${piece}`), "");
      assert.equal(regexReplace(text, pattern, "X", 0), text.split(find).join("X"), `seed ${baseSeed}: ${text} / ${find}`);
      assert.equal(regexReplace(text, pattern, "X", nth), expected, `seed ${baseSeed}: ${text} / ${find} #${nth}`);
    });
  });

  it("REGEXTEST is TRUE exactly when REGEXEXTRACT finds a match", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES / 4 }).forEach(() => {
      const [text, find] = [randomText(random, 8), randomText(random, 2) || "b"];
      const test = formulaValue(`=REGEXTEST("${text}","${escaped(find)}")`);
      const extract = formulaValue(`=REGEXEXTRACT("${text}","${escaped(find)}")`);
      assert.equal(test, extract !== "#N/A", `seed ${baseSeed}: ${text} / ${find}`);
    });
  });
});
