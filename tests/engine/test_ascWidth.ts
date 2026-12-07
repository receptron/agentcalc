// ASC, DBCS and JIS against Mac Excel 365 ja-JP's recorded answers, and ASC over every code point:
// what ASC changes becomes ASCII or half-width katakana, and only the characters it has a half-width form for change.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { toHalfWidth } from "../../src/engine/widthText.ts";
import { expectAll } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("ASC, DBCS and JIS against Excel's recorded Mac ja-JP answers", () => {
  recordedCases("width-mac-ja-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe("ASC's exceptions", () => {
  it("keeps the voiced katakana outside the カ–ト and ハ–ホ rows", () =>
    expectAll([
      ['=ASC("ヴ")', "ヴ"],
      ['=ASC("ヷヺ")', "ヷヺ"],
      ['=ASC("ガヴパ")', "ｶﾞヴﾊﾟ"],
      ['=ASC("ウワヲ")', "ｳﾜｦ"],
    ]));

  it("turns the full-width yen sign into cp932's byte 0x5C, the backslash", () => expectAll([['=ASC("￥100")', "\\100"]]));
});

const LAST_BMP = 0xffff;
const FIRST_SURROGATE = 0xd800;
const LAST_SURROGATE = 0xdfff;
const HALF_KATAKANA_FIRST = 0xff61;
const HALF_KATAKANA_LAST = 0xff9f;
const ASCII_LIMIT = 0x80;

const isSingleByte = (character: string): boolean => {
  const codePoint = character.codePointAt(0) ?? 0;
  return codePoint < ASCII_LIMIT || (codePoint >= HALF_KATAKANA_FIRST && codePoint <= HALF_KATAKANA_LAST);
};
const bmpCharacters = (): string[] =>
  Array.from({ length: LAST_BMP + 1 }, (_, codePoint) => codePoint)
    .filter((codePoint) => codePoint < FIRST_SURROGATE || codePoint > LAST_SURROGATE)
    .map((codePoint) => String.fromCodePoint(codePoint));

describe("ASC over every BMP code point", () => {
  it("a character it changes becomes one or two single-byte characters", () => {
    bmpCharacters()
      .filter((character) => toHalfWidth(character) !== character)
      .forEach((character) => {
        const half = Array.from(toHalfWidth(character));
        assert.equal(half.length <= 2 && half.every(isSingleByte), true, character);
      });
  });

  it("a single-byte character, a hiragana or a kanji stays as it is", () => {
    bmpCharacters()
      .filter((character) => isSingleByte(character) || /[ぁ-ゖ一-鿿]/u.test(character))
      .forEach((character) => assert.equal(toHalfWidth(character), character, character));
  });
});
