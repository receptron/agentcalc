// SPLIT, JOIN and REGEXMATCH from Google Sheets: each argument rule from Google's function pages,
// the cases they list, and properties that hold for any text. Rerun a generated case with
// SHEETS_TEXT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isOneDimensional, joinedTexts, pieceValue, splitPieces, usesNonRe2Syntax } from "../../src/engine/functions/sheets-text-math.ts";
import { CALC_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { expectAll, formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const KEEP = { splitByEach: true, removeEmpty: false };
const DROP = { splitByEach: true, removeEmpty: true };

describe("SPLIT", () => {
  it("answers the cases on Google's page as one row", () => {
    assert.deepEqual(spilledBeside('=SPLIT("1,2,3", ",")', [[""]]), [[1, 2, 3]]);
    assert.deepEqual(spilledBeside('=SPLIT("Alas, poor Yorick"," ")', [[""]]), [["Alas,", "poor", "Yorick"]]);
  });

  it("splits at each character of the delimiter unless split_by_each is FALSE", () => {
    assert.deepEqual(splitPieces("Hello world", "lo", DROP), [["He", " w", "r", "d"]]);
    assert.deepEqual(splitPieces("a - b-c", " - ", { splitByEach: false, removeEmpty: true }), [["a", "b-c"]]);
    assert.deepEqual(spilledBeside('=SPLIT("a - b-c", " - ", FALSE)', [[""]]), [["a", "b-c"]]);
  });

  it("drops empty pieces unless remove_empty_text is FALSE", () => {
    assert.deepEqual(splitPieces(",a,,b,", ",", DROP), [["a", "b"]]);
    assert.deepEqual(splitPieces(",a,,b,", ",", KEEP), [["", "a", "", "b", ""]]);
    assert.deepEqual(spilledBeside('=SPLIT("a,,b",",",TRUE,FALSE)', [[""]]), [["a", "", "b"]]);
  });

  it("answers a piece that is a plain number as the number, and any other piece as written", () => {
    assert.equal(pieceValue("42"), 42);
    assert.equal(pieceValue(" -1.5e2 "), -150);
    assert.equal(pieceValue(".5"), 0.5);
    ["1,5", "1/2", "$3", "50%", "1e", "x1", "", " "].forEach((piece) => assert.equal(pieceValue(piece), piece, piece));
  });

  it("is #VALUE! for an empty delimiter, #CALC! when no piece is left, and an argument's error", () => {
    expectAll([
      ['=SPLIT("a","")', "#VALUE!"],
      ['=SPLIT(",,",",")', "#CALC!"],
      ['=SPLIT(1/0,",")', "#DIV/0!"],
      ['=SPLIT("a",NA())', "#N/A"],
      ['=SPLIT("a,b",",","x")', "#VALUE!"],
    ]);
    assert.equal(formulaValue('=SPLIT("",",",TRUE,FALSE)'), "");
  });

  it("reads a number as its text and a cell's text", () => {
    assert.deepEqual(spilledBeside('=SPLIT(1.25,".")', [[""]]), [[1, 25]]);
    assert.equal(valueBelow([["x;y"]], '=SPLIT(A1,";")'), "x");
  });
});

describe("JOIN", () => {
  it("answers the cases on Google's page", () => {
    expectAll([
      ['=JOIN(" and-a ",{1,2,"1 2 3 4"})', "1 and-a 2 and-a 1 2 3 4"],
      ['=JOIN(",",{1,2,3},{4;5;6})', "1,2,3,4,5,6"],
      ["=JOIN(,{1,2,3})", "123"],
    ]);
  });

  it("joins a range's cells in order, a blank one as empty text", () => {
    assert.equal(valueBelow([["a"], [""], ["c"]], '=JOIN("-",A1:A3)'), "a--c");
    assert.equal(valueBelow([["a", 2, true]], '=JOIN("/",A1:C1)'), "a/2/TRUE");
  });

  it("is #VALUE! for an array of more than one row and column, and the first error among the values", () => {
    expectAll([
      ['=JOIN("-",{1,2;3,4})', "#VALUE!"],
      ['=JOIN("-",1,NA(),#DIV/0!)', "#N/A"],
      ['=JOIN("-",{1,#DIV/0!})', "#DIV/0!"],
      ['=JOIN(1/0,"a")', "#DIV/0!"],
    ]);
    assert.equal(
      valueBelow(
        [
          [1, 2],
          [3, 4],
        ],
        '=JOIN("-",A1:B2)',
      ),
      "#VALUE!",
    );
  });

  it("writes numbers and logical values as Sheets shows them", () => {
    expectAll([['=JOIN("-",TRUE,1.5,-2)', "TRUE-1.5--2"]]);
  });
});

describe("REGEXMATCH", () => {
  it("is TRUE when any part of the text matches, with case", () => {
    expectAll([
      ['=REGEXMATCH("Spreadsheets","S.r")', true],
      ['=REGEXMATCH("Spreadsheets","^S.e")', false],
      ['=REGEXMATCH("Spreadsheets","sheet")', true],
      ['=REGEXMATCH("Spreadsheets","SHEET")', false],
      ['=REGEXMATCH("Spreadsheets","(?i)SHEET")', true],
    ]);
  });

  it("reads text only: a number or a logical value is #VALUE!, a blank cell empty text", () => {
    expectAll([
      ['=REGEXMATCH(123,"1")', "#VALUE!"],
      ['=REGEXMATCH(TRUE,"T")', "#VALUE!"],
      ['=REGEXMATCH(TEXT(123,"0"),"1")', true],
    ]);
    assert.equal(valueBelow([[""]], '=REGEXMATCH(A1,"^$")'), true);
  });

  it("refuses lookaround and backreferences, which RE2 (and so Sheets) does not have", () => {
    ["(?=a)a", "a(?!b)", "(?<=a)b", "(?<!a)b", "(a)\\1", "(?<n>a)\\k<n>", "[a](?=b)", "[^]](?=b)", "[]](?=)", "[\\]](?=b)"].forEach((pattern) =>
      assert.equal(usesNonRe2Syntax(pattern), true, pattern),
    );
    ["\\(?=a", "[(?=]", "[]a(?=]", "[^](?!]", "(?<n>a)", "(?:a)", "a\\d", "\\\\1"].forEach((pattern) =>
      assert.equal(usesNonRe2Syntax(pattern), false, pattern),
    );
    expectAll([
      ['=REGEXMATCH("ab","(?=a)a")', "#VALUE!"],
      ['=REGEXMATCH("aa","(a)\\1")', "#VALUE!"],
      ['=REGEXMATCH("ab","(?<n>a)b")', true],
    ]);
  });

  it("is #VALUE! for a pattern that is not one, and an argument's error", () => {
    expectAll([
      ['=REGEXMATCH("a","[")', "#VALUE!"],
      ['=REGEXMATCH(NA(),"a")', "#N/A"],
      ['=REGEXMATCH("a",1/0)', "#DIV/0!"],
    ]);
  });
});

describe("the rules over values already read", () => {
  it("takes a single row or column as one-dimensional, and nothing wider", () => {
    assert.equal(isOneDimensional([]), true);
    assert.equal(isOneDimensional([[1, 2, 3]]), true);
    assert.equal(isOneDimensional([[1], [2]]), true);
    assert.equal(
      isOneDimensional([
        [1, 2],
        [3, 4],
      ]),
      false,
    );
  });

  it("answers the first error among the texts", () => {
    assert.equal(joinedTexts("-", ["a", VALUE_ERROR, "b"]), VALUE_ERROR);
    assert.equal(joinedTexts("-", []), "");
  });
});

const baseSeed = Number(process.env.SHEETS_TEXT_SEED ?? Date.now() % 1_000_000);
const CASES = 300;
const ALPHABET = "ab,;";
const LONGEST = 12;
const randomText = (random: () => number): string =>
  Array.from({ length: Math.floor(random() * LONGEST) }, () => ALPHABET[Math.floor(random() * ALPHABET.length)] ?? "a").join("");
const piecesOf = (split: ReturnType<typeof splitPieces>): string[] => (Array.isArray(split) ? (split[0] ?? []).map(String) : []);

describe(`for generated text (seed ${baseSeed})`, () => {
  it("keeping empty pieces, joining them back with the delimiter gives the text", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const text = randomText(random);
      assert.equal(piecesOf(splitPieces(text, ",", KEEP)).join(","), text, `seed ${baseSeed}: ${text}`);
    });
  });

  it("splitting at each character is splitting at every one of them in turn", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach(() => {
      const text = randomText(random);
      assert.deepEqual(piecesOf(splitPieces(text, ",;", KEEP)), text.split(/[,;]/), `seed ${baseSeed}: ${text}`);
    });
  });

  it("dropping empty pieces leaves the non-empty ones, in order", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: CASES }).forEach(() => {
      const text = randomText(random);
      const expected = text.split(",").filter((piece) => piece !== "");
      const split = splitPieces(text, ",", DROP);
      if (expected.length === 0) assert.equal(split, CALC_ERROR, `seed ${baseSeed}: ${text}`);
      else assert.deepEqual(piecesOf(split), expected, `seed ${baseSeed}: ${text}`);
    });
  });
});
