// CODE numbers a half-width katakana by its cp932 single byte, as ja-JP Excel does (`CODE("ｱ")` is 177).
// The bytes come from Python's cp932 codec (fixtures/cp932-halfwidth-katakana.json); CHAR stays Windows-1252.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { characterOfCode, codeOfFirstCharacter } from "../../src/engine/functions/text-characters-math.ts";
import { jisTable } from "../../src/engine/jisX0208Runtime.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

const FIRST_HALFWIDTH_KATAKANA = 0xff61;
const LAST_HALFWIDTH_KATAKANA = 0xff9f;
const FIRST_KATAKANA_BYTE = 0xa1;
const LAST_KATAKANA_BYTE = 0xdf;
const LAST_CODE_POINT = 0x10ffff;

const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/cp932-halfwidth-katakana.json", import.meta.url), "utf8"));
const codes: unknown = typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, "codes") : undefined;
const isCodeTable = (value: unknown): value is Record<string, number> =>
  typeof value === "object" && value !== null && Object.values(value).every((code) => typeof code === "number");
assert.ok(isCodeTable(codes), "cp932-halfwidth-katakana.json holds codes");

const isHalfwidthKatakana = (point: number): boolean => point >= FIRST_HALFWIDTH_KATAKANA && point <= LAST_HALFWIDTH_KATAKANA;
const isKatakanaByte = (code: number): boolean => code >= FIRST_KATAKANA_BYTE && code <= LAST_KATAKANA_BYTE;

describe("CODE of a half-width katakana (cp932 single byte)", () => {
  it("answers Python's cp932 byte for every half-width katakana", () => {
    const fromCodec = Object.entries(codes);
    assert.equal(fromCodec.length, LAST_HALFWIDTH_KATAKANA - FIRST_HALFWIDTH_KATAKANA + 1);
    fromCodec.forEach(([character, code]) => assert.equal(codeOfFirstCharacter(character), code, character));
  });

  it("reads only the first character", () => {
    assert.equal(codeOfFirstCharacter("ｱｲｳ"), 177);
    assert.equal(codeOfFirstCharacter("ｶﾞ"), 182);
    assert.equal(codeOfFirstCharacter("aｱ"), 97);
  });

  it("keeps full-width katakana on JIS X 0208 and Windows-1252 characters on their codes", () => {
    assert.equal(codeOfFirstCharacter("ア"), 9506);
    assert.equal(codeOfFirstCharacter("ヲ"), 9586);
    assert.equal(codeOfFirstCharacter("゛"), 8491);
    assert.equal(codeOfFirstCharacter("±"), 177);
    assert.equal(codeOfFirstCharacter("ß"), 223);
    assert.equal(codeOfFirstCharacter("¡"), 161);
    assert.equal(codeOfFirstCharacter("€"), 128);
  });

  it("leaves CHAR at 161–223 on Windows-1252, so CODE→CHAR does not round-trip there", () => {
    Array.from({ length: LAST_KATAKANA_BYTE - FIRST_KATAKANA_BYTE + 1 }, (_, offset) => FIRST_KATAKANA_BYTE + offset).forEach((code) =>
      assert.equal(characterOfCode(code), String.fromCodePoint(code), String(code)),
    );
    assert.equal(characterOfCode(177), "±");
  });

  it("answers 161–223 only for the Windows-1252 character of that number or a half-width katakana", () => {
    Array.from({ length: LAST_CODE_POINT + 1 }, (_, point) => point).forEach((point) => {
      const code = codeOfFirstCharacter(String.fromCodePoint(point));
      const inKatakanaBytes = typeof code === "number" && isKatakanaByte(code);
      const expected = isHalfwidthKatakana(point) || (inKatakanaBytes && point === code);
      assert.equal(inKatakanaBytes, expected, `U+${point.toString(16)} answered ${String(code)}`);
    });
  });

  it("puts no half-width katakana in the JIS X 0208 table", () => {
    Object.keys(codes).forEach((character) => assert.equal(jisTable().codeOfCharacter.get(character), undefined, character));
  });
});

describe("CODE of a half-width katakana against Excel's recorded ja-JP answers", () => {
  recordedCases("code-halfwidth-katakana-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
