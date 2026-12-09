// The B functions, which count bytes as Excel does with a double-byte language as the default, and the
// width conversions ASC, DBCS and JIS. Generated checks: rerun with BYTE_TEXT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { byteLength, characterBytes, indexAtByte, leftBytes, midBytes, replaceBytes, rightBytes } from "../../src/engine/byteText.ts";
import { toFullWidth, toHalfWidth } from "../../src/engine/widthText.ts";
import { expectAll, formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("what a character counts", () => {
  it("kana, kanji, Hangul, full-width forms, Shift_JIS symbols and Latin-1 letters are two bytes", () => {
    ["熊", "あ", "ア", "가", "Ａ", "　", "〜", "○", "①", "※", "Д", "𠮷", "é", "ñ", "â"].forEach((character) =>
      assert.equal(characterBytes(character), 2, character),
    );
  });

  it("ASCII, Latin Extended-B letters and half-width katakana are one byte; an emoji counts as LEN counts it", () => {
    ["a", "~", "\\", "ƀ", "Ɓ", "ｱ", "ﾞ"].forEach((character) => assert.equal(characterBytes(character), 1, character));
    assert.equal(characterBytes("😀"), "😀".length);
  });
});

describe("Google's and Microsoft's examples", () => {
  // The documents count ñ as one byte, as Win ja-JP does; Mac ja-JP, the reference, counts it as two.
  it("answer as documented, with ñ two bytes", () =>
    expectAll([
      ['=LENB("熊本")', 4],
      ['=LENB("Aeñ")', 4],
      ['=LEN("熊本")', 2],
      ['=MIDB("Aeñds",2,3)', "eñ"],
      ['=LEFTB("Aeñds",2)', "Ae"],
      ['=RIGHTB("Aeñds",2)', "ds"],
      ['=LEFTB("東京都",4)', "東京"],
      ['=FINDB("都","東京都")', 5],
      ['=REPLACEB("東京都",5,2,"府")', "東京府"],
    ]));
});

describe("a cut through a double-byte character", () => {
  it("keeps a space for the half inside the count", () =>
    expectAll([
      ['=LEFTB("熊本",3)', "熊 "],
      ['=RIGHTB("熊本",3)', " 本"],
      ['=MIDB("熊本市",2,4)', " 本 "],
      ['=REPLACEB("熊本",2,2,"x")', " x "],
    ]));

  it("keeps no space inside a character that is not double-byte: an emoji is two bytes, one per UTF-16 unit", () =>
    expectAll([
      ['=LEFTB("😀a",1)', "\uD83D"],
      ['=LEFTB("😀a",2)', "😀"],
      ['=MIDB("😀a",2,2)', "\uDE00a"],
      ['=REPLACEB("😀a",1,1,"x")', "x\uDE00a"],
      ['=LEFTB("𠮷",1)', " "],
    ]));
});

describe("FINDB and SEARCHB", () => {
  it("take a start in bytes and answer a byte position", () =>
    expectAll([
      ['=FINDB("本","熊本熊本",4)', 7],
      ['=FINDB("本","熊本熊本",2)', 3],
      ['=SEARCHB("b","熊AB")', 4],
      ['=SEARCHB("?B","熊AB")', 3],
      ['=FINDB("","熊本",5)', 5],
      ['=FINDB("","熊本",2)', 2],
      ['=SEARCHB("","熊本",4)', 4],
    ]));

  it("refuse a start below 1 or past the end, and no match", () =>
    expectAll([
      ['=FINDB("x","熊本")', "#VALUE!"],
      ['=FINDB("本","熊本",0)', "#VALUE!"],
      ['=FINDB("本","熊本",6)', "#VALUE!"],
      ['=FINDB("b","熊AB")', "#VALUE!"],
    ]));
});

describe("counts and starts", () => {
  it("are checked as the functions without B check them", () =>
    expectAll([
      ['=LEFTB("熊本")', " "],
      ['=LEFTB("abc",-1)', "#VALUE!"],
      ['=RIGHTB("abc",1.9)', "c"],
      ['=MIDB("abc",0,1)', "#VALUE!"],
      ['=MIDB("abc",2,-1)', "#VALUE!"],
      ['=MIDB("abc",9,1)', ""],
      ['=MIDB("abc",3,5)', "c"],
      ['=REPLACEB("abc",0,1,"x")', "#VALUE!"],
      ['=REPLACEB("abc",9,1,"x")', "abcx"],
      ["=LENB(1/0)", "#DIV/0!"],
    ]));

  it("go element by element over a range", () => {
    assert.deepEqual(spilledBeside("=LENB(A1:A2)", [["熊本"], ["ab"]]), [[4], [2]]);
  });
});

describe("ASC, DBCS and JIS", () => {
  it("change the width of ASCII, the ideographic space and katakana", () =>
    expectAll([
      ['=ASC("ＡＢｃ１２　ガパヴ")', "ABc12 ｶﾞﾊﾟヴ"],
      ['=ASC("がな漢字")', "がな漢字"],
      ['=DBCS("ABc12 ｶﾞﾊﾟｳﾞ")', "ＡＢｃ１２　ガパヴ"],
      ['=JIS("ｶﾀｶﾅ｡")', "カタカナ。"],
      ['=DBCS("ｱﾞ")', "ア゛"],
    ]));

  it("turn every half-width katakana full-width and back", () => {
    const halves = Array.from({ length: 0xff9f - 0xff61 + 1 }, (_, offset) => String.fromCodePoint(0xff61 + offset)).join("");
    assert.equal(toHalfWidth(toFullWidth(halves)), halves);
  });
});

describe("PHONETIC", () => {
  it("answers the cell's own text, with no reading kept", () => {
    assert.equal(valueBelow([["熊本"]], "=PHONETIC(A1)"), "熊本");
    assert.equal(valueBelow([[5]], "=PHONETIC(A1)"), "");
    assert.equal(valueBelow([["x"]], '=PHONETIC("x")'), "#VALUE!");
    assert.equal(formulaValue("=PHONETIC(Nowhere!A1)"), "#REF!");
  });
});

const baseSeed = Number(process.env["BYTE_TEXT_SEED"] ?? Date.now() % 1_000_000);
const SINGLE = ["a", "B", "7", " ", "ƀ", "ｱ", "~", "😀"];
const MIXED = [...SINGLE, "熊", "本", "あ", "Ａ", "○"];
const textOf = (random: () => number, characters: readonly string[]): string =>
  Array.from({ length: Math.floor(random() * 8) }, () => pick(random, characters)).join("");
const countOf = (random: () => number): number => Math.floor(random() * 12);

describe("a long text", () => {
  it("of the longest a cell holds is searched to its end", () => {
    assert.equal(valueBelow([["a".repeat(32767)]], '=FINDB("z",A1)'), "#VALUE!");
    assert.equal(valueBelow([["a".repeat(32766) + "z"]], '=FINDB("z",A1)'), 32767);
  });
});

describe(`generated texts (seed ${baseSeed})`, () => {
  it("without double-byte characters, each B function answers as the function without B", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 200 }).forEach(() => {
      const text = textOf(random, SINGLE);
      const count = countOf(random);
      const start = 1 + countOf(random);
      const message = `seed ${baseSeed}: ${JSON.stringify(text)} ${start} ${count}`;
      assert.equal(byteLength(text), text.length, message);
      assert.equal(leftBytes(text, count), text.slice(0, count), message);
      assert.equal(rightBytes(text, count), count === 0 ? "" : text.slice(-count), message);
      assert.equal(midBytes(text, start, count), text.slice(start - 1, start - 1 + count), message);
      assert.equal(replaceBytes(text, start, count, "x"), text.slice(0, start - 1) + "x" + text.slice(start - 1 + count), message);
    });
  });

  it("a count that is no number keeps nothing", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: 50 }).forEach(() => {
      const text = textOf(random, MIXED);
      assert.equal(leftBytes(text, Number.NaN), "", `seed ${baseSeed}: ${JSON.stringify(text)}`);
      assert.equal(rightBytes(text, Number.NaN), "", `seed ${baseSeed}: ${JSON.stringify(text)}`);
    });
  });

  it("a cut is the count in bytes, and the pieces put back are the text", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: 200 }).forEach(() => {
      const text = textOf(random, MIXED);
      const count = countOf(random);
      const message = `seed ${baseSeed}: ${JSON.stringify(text)} ${count}`;
      const expected = Math.min(count, byteLength(text));
      assert.equal(byteLength(leftBytes(text, count)), expected, message);
      assert.equal(byteLength(rightBytes(text, count)), expected, message);
      const split = leftBytes(text, count);
      if (text.startsWith(split)) assert.equal(replaceBytes(text, 1, count, split), text, message);
      assert.notEqual(indexAtByte(text, byteLength(text) + 1), null, message);
    });
  });
});
