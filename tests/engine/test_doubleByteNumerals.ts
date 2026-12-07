// `[DBNum1]`–`[DBNum4]` numerals, as Excel ja-JP writes them.
// Expected answers are Excel's, as formulon recorded them (tests/engine/fixtures/dbnum-numerals-excel.json).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { digitByDigit, doubleByteSystemOf, fieldNumerals, generalDigits, generalNumerals, withPlaceUnits } from "../../src/engine/doubleByteNumerals.ts";
import { doubleByteStyle, type Numerals } from "../../src/engine/numeralStyles.ts";
import { formatNumber } from "../../src/engine/formatter.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { seededRandom } from "./textCellRead.ts";

/** ja-JP's `[DBNumN]`. */
const ja = (level: number): Numerals => doubleByteStyle(level, "ja");

describe("doubleByteNumerals", () => {
  it("writes each digit in the system's script", () => {
    assert.equal(digitByDigit("1234567890", ja(1)), "一二三四五六七八九〇");
    assert.equal(digitByDigit("1234567890", ja(2)), "壱弐参四伍六七八九〇");
    assert.equal(digitByDigit("1234567890", ja(3)), "１２３４５６７８９０");
    assert.equal(digitByDigit("1234567890", ja(4)), "1234567890");
    assert.equal(digitByDigit("1,234.5", ja(1)), "一,二三四.五");
  });

  it("writes place units, leaving out a 1 before 十 百 千 but not before 万 億 兆", () => {
    const cases: [string, string][] = [
      ["11", "十一"],
      ["101", "百一"],
      ["1010", "千十"],
      ["10100", "一万百"],
      ["10001000", "千万千"],
      ["100001000", "一億千"],
      ["1234567890123", "一兆二千三百四十五億六千七百八十九万百二十三"],
      ["1000000000000000", "千兆"],
      ["0", "〇"],
    ];
    cases.forEach(([digits, expected]) => assert.equal(withPlaceUnits(digits, ja(1)), expected, digits));
  });

  it("writes the formal forms under DBNum2 with every 1, and full-width digits under DBNum3", () => {
    assert.equal(withPlaceUnits("1402560", ja(2)), "壱百四拾萬弐阡伍百六拾");
    assert.equal(withPlaceUnits("90090", ja(2)), "九萬九拾");
    assert.equal(withPlaceUnits("1402560", ja(3)), "百４十万２千５百６十");
    assert.equal(withPlaceUnits("10000", ja(3)), "１万");
    assert.equal(withPlaceUnits("1402560", ja(4)), "1402560");
  });

  it("writes a padded field below ten digit by digit, any other with place units", () => {
    assert.equal(fieldNumerals("09", ja(1)), "〇九");
    assert.equal(fieldNumerals("00", ja(1)), "〇〇");
    assert.equal(fieldNumerals("10", ja(1)), "十");
    assert.equal(fieldNumerals("303", ja(1)), "三百三");
    assert.equal(fieldNumerals("5", ja(2)), "伍");
  });

  it("writes General's decimals digit by digit and keeps its sign", () => {
    assert.equal(generalNumerals("-1234.5", ja(1)), "-千二百三十四.五");
    assert.equal(generalNumerals("0.5", ja(1)), "〇.五");
    assert.equal(generalNumerals("1E+21", ja(1)), null);
    assert.equal(generalDigits(1234567890123), "1234567890123");
    assert.equal(generalDigits(1e21), null);
    assert.equal(generalDigits(1e20), null);
    assert.equal(generalDigits(1e15), "1000000000000000");
  });

  it("writes the digits one by one past the largest unit, rather than lose their place", () => {
    assert.equal(withPlaceUnits("100000000000000000000", ja(1)), "一〇〇〇〇〇〇〇〇〇〇〇〇〇〇〇〇〇〇〇〇");
    assert.equal(withPlaceUnits("10000000000000000000", ja(1)), "千京");
  });

  it("finds the section's DBNum outside quoted text", () => {
    assert.equal(doubleByteSystemOf("[DBNum2]0"), 2);
    assert.equal(doubleByteSystemOf("[dbnum3]G/標準"), 3);
    assert.equal(doubleByteSystemOf('"[DBNum1]"0'), null);
    assert.equal(doubleByteSystemOf("[DBNum5]0"), null);
    assert.equal(doubleByteSystemOf(""), null);
  });
});

describe("the cell display under DBNum", () => {
  it("writes the numerals as TEXT does", () => {
    assert.equal(formatNumber(1234, "[DBNum1]0"), "一二三四");
    assert.equal(formatNumber(45383, "[DBNum1]ggge年m月d日"), "令和六年四月一日");
    assert.equal(formatNumber(1234.5, "[DBNum2]G/標準"), "壱阡弐百参拾四.伍");
  });

  it("lets a section's DBNum win over a locale code's numerals", () => {
    assert.equal(formatNumber(1234, "[DBNum1][$-2000000]0"), "一二三四");
    assert.equal(formatNumber(1234, "[$-2000000]0"), "١٢٣٤");
  });
});

// An independent reader of place-unit numerals, to check the writer against.
const SYSTEM_DIGITS: Record<1 | 2 | 3, string> = { 1: "〇一二三四五六七八九", 2: "〇壱弐参四伍六七八九", 3: "０１２３４５６７８９" };
const SMALL: Record<string, number> = { 十: 10, 拾: 10, 百: 100, 千: 1000, 阡: 1000 };
const LARGE: Record<string, number> = { 万: 1e4, 萬: 1e4, 億: 1e8, 兆: 1e12 };

function readPlaceUnits(text: string, system: 1 | 2 | 3): number {
  const state = { total: 0, group: 0, digit: -1 };
  Array.from(text).forEach((char) => {
    const digit = SYSTEM_DIGITS[system].indexOf(char);
    if (digit >= 0) state.digit = digit;
    else if (SMALL[char] !== undefined) {
      state.group += (state.digit < 0 ? 1 : state.digit) * SMALL[char];
      state.digit = -1;
    } else {
      state.total += (state.group + Math.max(state.digit, 0)) * (LARGE[char] ?? Number.NaN);
      [state.group, state.digit] = [0, -1];
    }
  });
  return state.total + state.group + Math.max(state.digit, 0);
}

const GENERATED_NUMBERS = 3000;
const GENERATOR_SEED = 770;
const LARGEST = 1e15;

describe("place units over generated whole numbers", () => {
  const random = seededRandom(GENERATOR_SEED);
  const numbers = Array.from({ length: GENERATED_NUMBERS }, () => Math.floor(random() ** 3 * LARGEST));
  const systems: (1 | 2 | 3)[] = [1, 2, 3];

  it("reads back as the number it was written from", () => {
    numbers.forEach((value) =>
      systems.forEach((system) => assert.equal(readPlaceUnits(withPlaceUnits(String(value), ja(system)), system), value, `${value} ${system}`)),
    );
  });

  it("writes one numeral per digit digit by digit, and DBNum4 as ASCII", () => {
    const allSystems = [1, 2, 3, 4];
    numbers.forEach((value) =>
      allSystems.forEach((system) => assert.equal(Array.from(digitByDigit(String(value), ja(system))).length, String(value).length, `${value} ${system}`)),
    );
    numbers.forEach((value) => assert.equal(withPlaceUnits(String(value), ja(4)), String(value)));
  });
});

describe("DBNum numerals against Excel's recorded answers", () => {
  recordedCases("dbnum-numerals-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
