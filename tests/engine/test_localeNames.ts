// A locale tag in a date code (`[$-407]mmmm`) names months, weekdays and AM/PM in its language, as
// Excel's recorded answers show (tests/engine/fixtures/locale-tag-names-excel.json). The generated
// part checks that a tag changes only the name fields, each to the same month or weekday, `b` to the
// Gregorian year under any tag but a Thai one, and `e` and the years as the tag's calendar writes them
// (tagCalendar.ts; a numeral-system tag writes the fields in its digits).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { readBeside, seededRandom } from "./textCellRead.ts";
import { localeNamesOf, type LocaleNames } from "../../src/engine/localeNames.ts";
import { parseDateFormat, renderDatePattern } from "../../src/engine/textDateFormat.ts";
import { tagCalendarOf, type YearReading } from "../../src/engine/tagCalendar.ts";
import { DAY_NAMES_FULL, DAY_NAMES_SHORT, MONTH_NAMES_FULL, MONTH_NAMES_SHORT, type NameList } from "../../src/engine/date-utils.ts";

describe("locale-tag names against Excel's recorded answers", () => {
  recordedCases("locale-tag-names-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}`, () => assertRecordedCase(recorded));
  });
});

const firstMonth = (section: string): string | undefined => localeNamesOf(section)?.monthsFull[0];

describe("localeNamesOf: which tag names which language", () => {
  it("reads a hex LCID by its low 16 bits", () => {
    assert.equal(firstMonth("[$-407]mmmm"), "Januar");
    assert.equal(firstMonth("[$-0040C]mmmm"), "janvier");
    assert.equal(firstMonth("[$-30411]mmmm"), "1月");
    assert.equal(firstMonth("[$-7041E]mmmm"), "มกราคม");
  });

  it("reads a language tag up to its comma, a language code before a hex number", () => {
    assert.equal(firstMonth("[$-de]mmmm"), "Januar");
    assert.equal(firstMonth("[$-JA-jp]mmmm"), "1月");
    assert.equal(firstMonth("[$-th-TH,107]mmmm"), "มกราคม");
    assert.equal(firstMonth("[$-pt-BR-x-y]mmmm"), "janeiro");
  });

  it("tells the regions that differ apart", () => {
    assert.equal(localeNamesOf("[$-80A]")?.daysShort[0], "dom.");
    assert.equal(localeNamesOf("[$-C0A]")?.daysShort[0], "do.");
    assert.equal(localeNamesOf("[$-es-MX]")?.daysShort[0], "dom.");
    assert.equal(localeNamesOf("[$-404]")?.daysShort[0], "週日");
    assert.equal(localeNamesOf("[$-zh-Hant]")?.daysShort[0], "週日");
    assert.equal(localeNamesOf("[$-804]")?.daysShort[0], "周日");
    assert.equal(localeNamesOf("[$-zh]")?.daysShort[0], "周日");
  });

  it("reads a currency bracket's locale too", () => {
    assert.equal(firstMonth("[$€-407] mmmm"), "Januar");
  });

  it("reads no tag inside quoted text or after a backslash", () => {
    assert.equal(firstMonth('"[$-411]" mmmm'), undefined);
    assert.equal(firstMonth("\\[$-411] mmmm"), undefined);
    assert.equal(firstMonth('"x" [$-407]mmmm'), "Januar");
  });

  it("answers null for no tag, English, an unknown locale and a numeral system alone", () => {
    ["mmmm", "[$-409]mmmm", "[$-ZZZ]mmmm", "[$-]mmmm", "[$-0]mmmm", "[$-D000000]mmmm", "[$-F800]", "[$€]mmmm", "[Red]mmmm", ""].forEach((section) =>
      assert.equal(localeNamesOf(section), null, section),
    );
  });
});

describe("TEXT and the locale tag", () => {
  it("takes the tag from the first section for every section, and ignores one in a later section", () => {
    assert.deepEqual(readBeside("", ['=TEXT(0,"[$-411]mmmm;0;mmmm")', '=TEXT(0,"mmmm;0;[$-411]mmmm")', '=TEXT(-45356,"[$-407]0;mmmm")']), [
      "1月",
      "January",
      "März",
    ]);
  });

  it("writes AM/PM in the language and the case its a is written in; A/P stays", () => {
    assert.deepEqual(readBeside("", ['=TEXT(45356.75,"[$-411]h AM/PM")', '=TEXT(45356.75,"[$-80A]h am/pm")', '=TEXT(45356.75,"[$-411]h A/P")']), [
      "6 午後",
      "6 p. m.",
      "6 P",
    ]);
  });
});

// ---- generated: a tag changes only the name fields, each to the same month or weekday, and `b` ----

const TAGS = [
  "",
  "[$-409]",
  "[$-411]",
  "[$-407]",
  "[$-40C]",
  "[$-30411]",
  "[$-7041E]",
  "[$-D000000]",
  "[$-de]",
  "[$-zh-Hant]",
  "[$-es-MX]",
  "[$-C0A]",
  "[$-804]",
  "[$-ZZZ]",
  "[$€-407]",
  "[$-ru]",
  "[$-KO]",
];
const PARTS = ["yyyy", "yy", "m", "mm", "mmm", "mmmm", "mmmmm", "d", "dd", "ddd", "dddd", "h", "hh", "ss", "AM/PM", "am/pm", "A/P", "e", "b", "aaa"];
const MAX_PARTS = 5;
const SERIAL_SPAN = 60000;
const SECONDS_PER_DAY = 86400;
const CASES_PER_SEED = 500;
const SEEDS = [1, 2, 3];
const SEPARATOR = "|";

const ENGLISH_LISTS: Record<string, NameList> = { mmmm: MONTH_NAMES_FULL, mmm: MONTH_NAMES_SHORT, dddd: DAY_NAMES_FULL, ddd: DAY_NAMES_SHORT };
const localeList = (part: string, names: LocaleNames): NameList | undefined =>
  ({ mmmm: names.monthsFull, mmm: names.monthsShort, dddd: names.daysFull, ddd: names.daysShort })[part];

/** What the tagged field must be, given the untagged one and the month: the same month, weekday or half-day in the locale's names. */
function expectedField(part: string, englishField: string, names: LocaleNames, monthIndex: number): string {
  if (part === "AM/PM" || part === "am/pm") {
    const marker = names.meridiem[englishField.toUpperCase() === "PM" ? 1 : 0];
    return part === "am/pm" ? marker.toLowerCase() : marker;
  }
  if (part === "mmmmm") return names.monthsFull[monthIndex]?.charAt(0) ?? "";
  const english = ENGLISH_LISTS[part];
  return english ? (localeList(part, names)?.[english.indexOf(englishField)] ?? "") : englishField;
}

const TANGUN_OFFSET = 2333;
const YEAR_PARTS: ReadonlySet<string> = new Set(["yyyy", "yy"]);

/** A year part as the calendar writes it, given the untagged codes of the same date. */
function calendarYear(part: string, years: YearReading, untaggedOf: (code: string) => string): string {
  const width = part === "yyyy" ? "yyyy" : "yy";
  if (years === "japaneseEra") return untaggedOf("ee");
  if (years === "thai") return untaggedOf(width === "yyyy" ? "bbbb" : "bb");
  if (years === "tangun") return String(Number(untaggedOf("yyyy")) + TANGUN_OFFSET).slice(width === "yyyy" ? 0 : -2);
  return untaggedOf(years === "taiwan" ? "yyyy" : width);
}

/** `e` and the years as the calendar writes them; any other field as given. */
function withCalendarYears(part: string, field: string, years: YearReading, untaggedOf: (code: string) => string): string {
  if (part === "e") return years === "host" || years === "japaneseEra" ? field : untaggedOf("yyyy");
  return YEAR_PARTS.has(part) ? calendarYear(part, years, untaggedOf) : field;
}

const THAI_TAGS: ReadonlySet<string> = new Set(["[$-7041E]"]);
const THAI_DIGITS_TAG = "[$-D000000]";
const THAI_ZERO = 0x0e50;
const inThaiDigits = (text: string): string => text.replace(/[0-9]/g, (digit) => String.fromCodePoint(THAI_ZERO + Number(digit)));

const render = (serial: number, code: string): string => {
  const date = parseDateFormat(code, serial);
  return date ? renderDatePattern(date.serial, date.tokens, date.numerals, date.names) : "";
};

function checkCase(random: () => number, label: string): void {
  const pick = (items: readonly string[]): string => items[Math.floor(random() * items.length)] ?? "";
  const tag = pick(TAGS);
  const parts = Array.from({ length: 1 + Math.floor(random() * MAX_PARTS) }, () => pick(PARTS));
  const body = parts.join(`"${SEPARATOR}"`);
  const serial = Math.floor(random() * SERIAL_SPAN) + Math.floor(random() * SECONDS_PER_DAY) / SECONDS_PER_DAY;
  const untagged = render(serial, body).split(SEPARATOR);
  const tagged = render(serial, `${tag}${body}`).replace(/^€/, "").split(SEPARATOR);
  const names = localeNamesOf(tag);
  const monthIndex = Number(render(serial, "m")) - 1;
  const gregorianB = tag !== "" && !THAI_TAGS.has(tag) ? render(serial, "yy") : null;
  const named = parts.map((part, index) => (names === null ? (untagged[index] ?? "") : expectedField(part, untagged[index] ?? "", names, monthIndex)));
  const years = tagCalendarOf(tag).years;
  const untaggedOf = (code: string): string => render(serial, code);
  const withYears = named.map((field, index) => withCalendarYears(parts[index] ?? "", field, years, untaggedOf));
  const withB = withYears.map((field, index) => (parts[index] === "b" && gregorianB !== null ? gregorianB : field));
  const expected = tag === THAI_DIGITS_TAG ? withB.map(inThaiDigits) : withB;
  assert.deepEqual(tagged, expected, `${label}: ${tag}${body} at ${serial}`);
}

describe("generated date codes under a locale tag", () => {
  it("change only their name fields, each to the same month, weekday or half-day, b to the Gregorian year, and e and the years by calendar", () => {
    const fromEnv = process.env["LOCALE_NAMES_SEED"];
    (fromEnv === undefined ? SEEDS : [Number(fromEnv)]).forEach((seed) => {
      const random = seededRandom(seed);
      Array.from({ length: CASES_PER_SEED }).forEach((_, index) => checkCase(random, `seed ${seed} case ${index} (rerun with LOCALE_NAMES_SEED=${seed})`));
    });
  });
});
