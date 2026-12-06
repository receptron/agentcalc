/**
 * The numerals Excel ja-JP writes under `[DBNum1]`–`[DBNum4]`: digit by digit (`一二三`), or with place
 * units (`千二百三十四`). Pure: digits in, text out.
 */

export type DoubleByteSystem = 1 | 2 | 3 | 4;

interface Numerals {
  digits: readonly string[];
  /** 十, 百, 千 (or their formal forms), the units inside a group of four digits. */
  smallUnits: readonly [string, string, string];
  /** 万, 億, 兆, 京: the unit of each group of four digits past the first. */
  largeUnits: readonly string[];
  /** Whether a 1 is written before 十, 百, 千 (`壱拾`), or left out (`十`). */
  writesOneBeforeSmallUnit: boolean;
}

const KANJI_DIGITS = ["〇", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
const NUMERALS: Readonly<Record<1 | 2 | 3, Numerals>> = {
  1: { digits: KANJI_DIGITS, smallUnits: ["十", "百", "千"], largeUnits: ["万", "億", "兆", "京"], writesOneBeforeSmallUnit: false },
  2: {
    digits: ["〇", "壱", "弐", "参", "四", "伍", "六", "七", "八", "九"],
    smallUnits: ["拾", "百", "阡"],
    largeUnits: ["萬", "億", "兆", "京"],
    writesOneBeforeSmallUnit: true,
  },
  3: {
    digits: ["０", "１", "２", "３", "４", "５", "６", "７", "８", "９"],
    smallUnits: ["十", "百", "千"],
    largeUnits: ["万", "億", "兆", "京"],
    writesOneBeforeSmallUnit: false,
  },
};
const GROUP_SIZE = 4;
const ASCII_DIGIT = /[0-9]/g;

const numeralsOf = (system: DoubleByteSystem): Numerals | null => (system === 4 ? null : NUMERALS[system]);

/** Every ASCII digit of `text` in the system's script; other characters stay. `[DBNum4]` writes ASCII in ja-JP. */
export function digitByDigit(text: string, system: DoubleByteSystem): string {
  const numerals = numeralsOf(system);
  return numerals ? text.replace(ASCII_DIGIT, (digit) => numerals.digits[Number(digit)] ?? digit) : text;
}

/** One group of up to four digits (most significant first) with its small units; "" for 0000. */
function groupText(group: string, numerals: Numerals): string {
  const places = Array.from(group.padStart(GROUP_SIZE, "0"));
  return places
    .map((digit, index) => {
      const unit = numerals.smallUnits[GROUP_SIZE - 2 - index] ?? "";
      if (digit === "0") return "";
      const dropsOne = digit === "1" && unit !== "" && !numerals.writesOneBeforeSmallUnit;
      return `${dropsOne ? "" : (numerals.digits[Number(digit)] ?? digit)}${unit}`;
    })
    .join("");
}

/** The groups of four of a digit string, least significant first. */
const groupsOf = (digits: string): string[] =>
  Array.from({ length: Math.ceil(digits.length / GROUP_SIZE) }, (_, index) => {
    const end = digits.length - index * GROUP_SIZE;
    return digits.slice(Math.max(0, end - GROUP_SIZE), end);
  });

/** A whole number written as ASCII digits, with place units (`1402560` is `百四十万二千五百六十`). */
export function withPlaceUnits(digits: string, system: DoubleByteSystem): string {
  const numerals = numeralsOf(system);
  if (!numerals) return digits;
  const groups = groupsOf(digits.replace(/^0+(?=\d)/, ""));
  // Past 京 there is no unit to write: the digits stand one by one rather than lose their place.
  if (groups.length > numerals.largeUnits.length + 1) return digitByDigit(digits, system);
  const written = groups
    .map((group, index) => {
      const text = groupText(group, numerals);
      return text === "" || index === 0 ? text : `${text}${numerals.largeUnits[index - 1] ?? ""}`;
    })
    .toReversed()
    .join("");
  return written === "" ? (numerals.digits[0] ?? "0") : written;
}

const DOUBLE_BYTE = /\[DBNum([1-4])\]/i;
const QUOTED = /"[^"]*"?|\\./g;
const PLAIN_NUMBER = /^(-?)(\d+)(?:\.(\d+))?$/;
// General under `[DBNum]` writes every digit of the number to Excel's 15 (`一兆二千…百二十三`), not General's 11 characters.
const SIGNIFICANT_DIGITS = 15;
// The largest magnitude recorded under `[DBNum]` General is 1E+15 (`千兆`); past 1E+16 General's own text is kept.
const LARGEST_PLACE_GENERAL = 1e16;

const isSystem = (value: number): value is DoubleByteSystem => value === 1 || value === 2 || value === 3 || value === 4;

/** The `[DBNumN]` a section names (outside its quoted text), or null. */
export function doubleByteSystemOf(section: string): DoubleByteSystem | null {
  const digit = Number(DOUBLE_BYTE.exec(section.replace(QUOTED, ""))?.[1]);
  return isSystem(digit) ? digit : null;
}

/** A field's digits (`09`, `10`, `303`): a padded field below ten digit by digit (`〇九`), else with place units. */
export function fieldNumerals(digits: string, system: DoubleByteSystem): string {
  return digits.length > 1 && digits.startsWith("0") ? digitByDigit(digits, system) : withPlaceUnits(digits, system);
}

/** The digits General writes a magnitude in under `[DBNum]`, as plain decimal text; null past what plain decimals show. */
export function generalDigits(magnitude: number): string | null {
  if (magnitude >= LARGEST_PLACE_GENERAL) return null;
  const text = String(Number(magnitude.toPrecision(SIGNIFICANT_DIGITS)));
  return PLAIN_NUMBER.test(text) ? text : null;
}

/** A plain decimal (`-1234.5`) as General writes it under `[DBNum]`: place units, then the decimals digit by digit. */
export function generalNumerals(text: string, system: DoubleByteSystem): string | null {
  const [, sign = "", whole = "", decimals] = PLAIN_NUMBER.exec(text) ?? [];
  if (whole === "") return null;
  const fraction = decimals === undefined ? "" : `.${digitByDigit(decimals, system)}`;
  return `${sign}${withPlaceUnits(whole, system)}${fraction}`;
}
