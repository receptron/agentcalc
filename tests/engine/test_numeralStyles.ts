// The DBNum numerals of zh-CN, zh-TW and ko-KR (also the numeral systems 0x1E–0x27 of a locale code),
// which section's `[DBNum]` reads in which language, and `b` under a locale tag. Expected answers are
// Excel's, as formulon recorded them (dbnum_place_one_filler, tests/engine/fixtures/lcid-numerals-excel.json).
// The generated part reads every style's place units back, and checks that a code without a locale tag
// reads its `[DBNum]` in ja-JP. Rerun with NUMERAL_STYLES_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withPlaceUnits } from "../../src/engine/doubleByteNumerals.ts";
import { doubleByteStyle, styleOfSystem, type Numerals } from "../../src/engine/numeralStyles.ts";
import { sectionNumerals } from "../../src/engine/sectionNumerals.ts";
import { writesBuddhistYear } from "../../src/engine/localeNames.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const FILLER_NUMBERS = [11, 101, 110, 1010, 10100, 90090, 100100, 1000001, 1402560, 100000001, 100001000, 10001000];
// Excel's `[DBNumN][s]` of FILLER_NUMBERS seconds, per locale and level (formulon dbnum_place_one_filler).
const RECORDED_FILLER: [string, number, string][] = [
  ["zh-CN", 1, "一十一|一百○一|一百一十|一千○一十|一万○一百|九万○九十|一十万○一百|一百万○一|一百四十万二千五百六十|一亿○一|一亿一千|一千万一千"],
  ["zh-CN", 2, "壹拾壹|壹佰零壹|壹佰壹拾|壹仟零壹拾|壹万零壹佰|玖万零玖拾|壹拾万零壹佰|壹佰万零壹|壹佰肆拾万贰仟伍佰陆拾|壹亿零壹|壹亿壹仟|壹仟万壹仟"],
  ["zh-CN", 3, "１十１|１百０１|１百１十|１千０１十|１万０１百|９万０９十|１十万０１百|１百万０１|１百４十万２千５百６十|１亿０１|１亿１千|１千万１千"],
  ["zh-TW", 1, "一十一|一百○一|一百一十|一千○一十|一萬○一百|九萬○九十|一十萬○一百|一百萬○一|一百四十萬二千五百六十|一億○一|一億一千|一千萬一千"],
  ["zh-TW", 2, "壹拾壹|壹佰零壹|壹佰壹拾|壹仟零壹拾|壹萬零壹佰|玖萬零玖拾|壹拾萬零壹佰|壹佰萬零壹|壹佰肆拾萬貳仟伍佰陸拾|壹億零壹|壹億壹仟|壹仟萬壹仟"],
  ["ko", 1, "一十一|一百一|一百一十|一千一十|一万一百|九万九十|一十万一百|一百万一|一百四十万二千五百\uF9D1十|一億一|一億一千|一千万一千"],
  ["ko", 3, "十１|百１|百十|千十|１万百|９万９十|十万百|百万１|百４十万２千５百６十|１億１|１億千|千万千"],
  ["ko", 4, "일십일|일백일|일백일십|일천일십|일만일백|구만구십|일십만일백|일백만일|일백사십만이천오백육십|일억일|일억일천|일천만일천"],
];

describe("zh-CN, zh-TW and ko-KR place units against Excel's recorded answers", () => {
  RECORDED_FILLER.forEach(([language, level, recorded]) => {
    it(`${language} DBNum${level}`, () => {
      const style = doubleByteStyle(level, language);
      assert.deepEqual(
        FILLER_NUMBERS.map((value) => withPlaceUnits(String(value), style)),
        recorded.split("|"),
      );
    });
  });

  it("writes ko-KR DBNum2 with the compatibility ideograph 拾", () => {
    assert.equal(withPlaceUnits("11", doubleByteStyle(2, "ko")), "壹拾壹");
  });

  it("names ASCII for a DBNum a language does not have", () => {
    ["ja", "zh-CN", "zh-TW"].forEach((language) => assert.equal(doubleByteStyle(4, language).placeUnits, null, language));
    ["en", "de", "th", ""].forEach((language) => assert.equal(doubleByteStyle(1, language).placeUnits, null, language));
  });
});

const digitsOf = (first: string, section: string): string | undefined => sectionNumerals(first, section)?.numerals.digits.join("");

describe("which language a section's [DBNum] reads in", () => {
  it("reads a later section's [DBNum] in the first section's tag language", () => {
    assert.equal(digitsOf("[$-412][DBNum4]0", "[DBNum4]0"), "영일이삼사오육칠팔구");
    assert.equal(digitsOf("[$-409]0", "[DBNum1]0"), "0123456789");
    assert.equal(digitsOf("[$-804]0", "[DBNum2]0"), "零壹贰叁肆伍陆柒捌玖");
    assert.equal(digitsOf("[$-zh-Hant]0", "[DBNum1]0"), "○一二三四五六七八九");
    assert.equal(digitsOf("[$-411]0", "[DBNum2]0"), "〇壱弐参四伍六七八九");
  });

  it("keeps ja-JP in the tag's own section, in a section with its own tag, and without a tag", () => {
    assert.equal(digitsOf("[$-412][DBNum4]0", "[$-412][DBNum4]0"), "0123456789");
    assert.equal(digitsOf("[DBNum4][$-412]0", "[DBNum4][$-412]0"), "0123456789");
    assert.equal(digitsOf("[$-409]0", "[$-412][DBNum1]0"), "〇一二三四五六七八九");
    assert.equal(digitsOf("0", "[DBNum1]0"), "〇一二三四五六七八九");
  });

  it("falls back to the first section's numeral system, a [DBNum] winning over it", () => {
    assert.equal(digitsOf("[$-D000000]0", "0"), "๐๑๒๓๔๕๖๗๘๙");
    assert.equal(sectionNumerals("[$-D000000]0", "0")?.isDoubleByte, false);
    assert.equal(digitsOf("[DBNum1][$-2000000]0", "[DBNum1][$-2000000]0"), "〇一二三四五六七八九");
    assert.equal(sectionNumerals("[$-409]0", "0"), null);
    assert.equal(sectionNumerals('"[$-412]"0', "[DBNum4]0")?.numerals.placeUnits, null);
  });
});

describe("b under a locale tag", () => {
  it("is the Buddhist year without a tag or under a Thai one, else the Gregorian year", () => {
    ["0", "yyyy", "[DBNum1]b", '"[$-409]"b', "[$-7041E]b", "[$-th-TH,107]b", "[$-41E]b"].forEach((code) => assert.equal(writesBuddhistYear(code), true, code));
    ["[$-409]b", "[$-]b", "[$-0]b", "[$-D000000]b", "[$-ja-JP,103]b", "[$€-407]b", "[$-40c]b"].forEach((code) =>
      assert.equal(writesBuddhistYear(code), false, code),
    );
  });
});

describe("locale tag numerals against Excel's recorded answers", () => {
  recordedCases("lcid-numerals-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}`, () => assertRecordedCase(recorded));
  });
});

// ---- generated ----

/** An independent reader of place-unit numerals in `style`: digits, units and skipped-place marks. */
function readPlaceUnits(text: string, style: Numerals): number {
  const units = style.placeUnits;
  if (units === null) return Number.NaN;
  const state = { total: 0, group: 0, digit: -1 };
  Array.from(text).forEach((char) => {
    const digit = style.digits.indexOf(char);
    const small = units.small.indexOf(char);
    const large = units.large.indexOf(char);
    if (digit > 0 || (digit === 0 && text.length === 1)) state.digit = digit;
    else if (small >= 0) [state.group, state.digit] = [state.group + (state.digit < 0 ? 1 : state.digit) * 10 ** (small + 1), -1];
    else if (large >= 0) [state.total, state.group, state.digit] = [state.total + (state.group + Math.max(state.digit, 0)) * 10 ** (4 * (large + 1)), 0, -1];
  });
  return state.total + state.group + Math.max(state.digit, 0);
}

const FIRST_SYSTEM = 0x1b;
const LAST_SYSTEM = 0x27;
const GENERATED = 1500;
const LARGEST = 1e15;
const SEED = Number(process.env["NUMERAL_STYLES_SEED"] ?? 927);
const STYLES = Array.from({ length: LAST_SYSTEM - FIRST_SYSTEM + 1 }, (_, index) => styleOfSystem(FIRST_SYSTEM + index)).filter(
  (style): style is Numerals => style !== undefined,
);

describe(`generated numbers and codes (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  const numbers = Array.from({ length: GENERATED }, () => Math.floor(random() ** 3 * LARGEST));

  it("reads back in every CJK style as the number it was written from, a skipped-place mark only before a digit", () => {
    STYLES.forEach((style, index) =>
      numbers.forEach((value) => {
        const written = withPlaceUnits(String(value), style);
        assert.equal(readPlaceUnits(written, style), value, `system ${FIRST_SYSTEM + index} ${value}: ${written}`);
        if (style.placeUnits?.marksSkippedPlaces && value > 0) assert.ok(!written.endsWith(style.digits[0] ?? ""), written);
      }),
    );
  });

  it("reads a [DBNum] in ja-JP wherever no section holds a locale tag", () => {
    const bodies = ["0", "[DBNum1]0", "[DBNum2]G/標準", "[DBNum3]d", "[DBNum4]0", '"x"0'];
    Array.from({ length: GENERATED }).forEach(() => {
      const [first, section] = [pick(random, bodies), pick(random, bodies)];
      const level = /DBNum(\d)/.exec(section)?.[1];
      const expected = level === undefined ? null : doubleByteStyle(Number(level), "ja");
      assert.equal(sectionNumerals(first, section)?.numerals ?? null, expected, `${first};${section}`);
    });
  });
});
