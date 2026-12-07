/**
 * The numerals `[DBNum1]`–`[DBNum4]` write in ja-JP, zh-CN, zh-TW and ko-KR, which are also the numeral
 * systems 0x1B–0x27 of a `[$-NN000000]` locale code. Each as Mac Excel 365 writes it (formulon's
 * locale_tokens goldens). Pure tables.
 */

export interface PlaceUnits {
  /** 十, 百, 千 (or their formal forms), the units inside a group of four digits. */
  small: readonly [string, string, string];
  /** 万, 億, 兆, 京: the unit of each group of four digits past the first. */
  large: readonly string[];
  /** Whether a 1 is written before 十, 百, 千 (`壱拾`, `一十`), or left out (`十`). */
  writesOneBeforeSmallUnit: boolean;
  /** The same in a clock field (a month, an hour): zh-CN and ko-KR write `十` there, `一十` elsewhere. */
  writesOneInClockField: boolean;
  /** Whether the zero digit stands once for each run of skipped places inside a number (`一百○一`). */
  marksSkippedPlaces: boolean;
}

export interface Numerals {
  digits: readonly string[];
  /** The place units a whole number is written with, or null for digits only. */
  placeUnits: PlaceUnits | null;
  /** Whether a clock field writes digits rather than place units (`[DBNum3]`). */
  writesClockFieldDigits: boolean;
}

const listed = (digits: string): string[] => Array.from(digits);

export const ASCII_NUMERALS: Numerals = { digits: listed("0123456789"), placeUnits: null, writesClockFieldDigits: false };

const FULL_WIDTH = listed("０１２３４５６７８９");
const JAPANESE_LARGE = ["万", "億", "兆", "京"];
const FORMAL_LARGE = ["萬", "億", "兆", "京"];
const SIMPLIFIED_LARGE = ["万", "亿", "兆", "京"];
const PLAIN_SMALL: PlaceUnits["small"] = ["十", "百", "千"];
const CHINESE_FORMAL_SMALL: PlaceUnits["small"] = ["拾", "佰", "仟"];

const units = (small: PlaceUnits["small"], large: readonly string[], ones: [boolean, boolean], marksSkippedPlaces: boolean): PlaceUnits => ({
  small,
  large,
  writesOneBeforeSmallUnit: ones[0],
  writesOneInClockField: ones[1],
  marksSkippedPlaces,
});

const numerals = (digits: string | string[], placeUnits: PlaceUnits, writesClockFieldDigits = false): Numerals => ({
  digits: typeof digits === "string" ? listed(digits) : digits,
  placeUnits,
  writesClockFieldDigits,
});

const JAPANESE_FULL_WIDTH = numerals(FULL_WIDTH, units(PLAIN_SMALL, JAPANESE_LARGE, [false, false], false), true);
const chineseFullWidth = (large: readonly string[]): Numerals => numerals(FULL_WIDTH, units(PLAIN_SMALL, large, [true, true], true), true);

// The systems in locale-code order: ja-JP DBNum1–3, zh-CN DBNum1–3, zh-TW DBNum1–3, ko-KR DBNum1–4.
// Korean Hanja digits: 六, 參, 零 and 拾 are the compatibility ideographs U+F9D1, U+F96B, U+F9B2 and U+F973.
const STYLES: readonly Numerals[] = [
  numerals("〇一二三四五六七八九", units(PLAIN_SMALL, JAPANESE_LARGE, [false, false], false)),
  numerals("〇壱弐参四伍六七八九", units(["拾", "百", "阡"], FORMAL_LARGE, [true, true], false)),
  JAPANESE_FULL_WIDTH,
  numerals("○一二三四五六七八九", units(PLAIN_SMALL, SIMPLIFIED_LARGE, [true, false], true)),
  numerals("零壹贰叁肆伍陆柒捌玖", units(CHINESE_FORMAL_SMALL, SIMPLIFIED_LARGE, [true, true], true)),
  chineseFullWidth(SIMPLIFIED_LARGE),
  numerals("○一二三四五六七八九", units(PLAIN_SMALL, FORMAL_LARGE, [true, false], true)),
  numerals("零壹貳參肆伍陸柒捌玖", units(CHINESE_FORMAL_SMALL, FORMAL_LARGE, [true, true], true)),
  chineseFullWidth(FORMAL_LARGE),
  numerals("０一二三四五六七八九", units(PLAIN_SMALL, JAPANESE_LARGE, [true, false], false)),
  numerals("零壹貳參四伍六七八九", units(["拾", "百", "阡"], FORMAL_LARGE, [true, true], false)),
  JAPANESE_FULL_WIDTH,
  numerals("영일이삼사오육칠팔구", units(["십", "백", "천"], ["만", "억", "조", "경"], [true, false], false)),
];

const FIRST_STYLE_SYSTEM = 0x1b;
// Where each language's DBNum1 stands in STYLES; DBNum2–4 follow it.
const FIRST_DOUBLE_BYTE: Readonly<Record<string, number>> = { ja: 0, "zh-CN": 3, "zh-TW": 6, ko: 9 };
const STYLES_PER_LANGUAGE: Readonly<Record<string, number>> = { ja: 3, "zh-CN": 3, "zh-TW": 3, ko: 4 };

/** The numerals of a locale code's numeral system 0x1B–0x27, or undefined for any other. */
export const styleOfSystem = (system: number): Numerals | undefined => STYLES[system - FIRST_STYLE_SYSTEM];

/** What `[DBNumN]` writes in `language` (`ja`, `zh-CN`, `zh-TW`, `ko`): ASCII where it names no numerals
 *  (`[DBNum4]` outside ko-KR, any DBNum in another language). */
export function doubleByteStyle(level: number, language: string): Numerals {
  const first = FIRST_DOUBLE_BYTE[language];
  const count = STYLES_PER_LANGUAGE[language] ?? 0;
  if (first === undefined || level < 1 || level > count) return ASCII_NUMERALS;
  return STYLES[first + level - 1] ?? ASCII_NUMERALS;
}
