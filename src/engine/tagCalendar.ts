/**
 * The calendar a format code's locale tag picks, as Mac Excel ja-JP reads it: a hex LCID's bits 16–23
 * (`[$-30411]` the Japanese era, `[$-7041E]` Thai Buddhist years), else the tag's language. It decides
 * how the year and era codes write and whose month and weekday names a date code writes. Pure: the
 * first section in, a calendar out.
 */

import { ENGLISH, JAPANESE, TAIWAN_CALENDAR, localeNamesOf, localeTagOf, tagLcidOf, tagLocaleOf, type LocaleNames } from "./localeNames";

/** How `y`, `e`, `g` and `r` write: `host` keeps ja-JP's Japanese era for `e`, `g` and `r`. */
export type YearReading = "host" | "gregorian" | "japaneseEra" | "taiwan" | "tangun" | "thai";
/** Whose month and weekday names: the tag's language, English, ja-JP's (the host's), or the Taiwan calendar's. */
type NameSource = "tag" | "english" | "host" | "taiwan";

export interface TagCalendar {
  years: YearReading;
  names: NameSource;
}

const HOST: TagCalendar = { years: "host", names: "tag" };
const GREGORIAN: TagCalendar = { years: "gregorian", names: "tag" };
const BY_CALENDAR: Record<number, TagCalendar> = {
  1: GREGORIAN,
  2: { years: "gregorian", names: "english" },
  3: { years: "japaneseEra", names: "tag" },
  4: { years: "taiwan", names: "taiwan" },
  5: { years: "tangun", names: "host" },
  7: { years: "thai", names: "tag" },
};
const CALENDAR_NAMES: Record<Exclude<NameSource, "tag">, LocaleNames> = { english: ENGLISH, host: JAPANESE, taiwan: TAIWAN_CALENDAR };
// A calendar no recording covers writes Gregorian years under ja-JP's names (`[$-D0409]`).
const OTHER_CALENDAR: TagCalendar = { years: "gregorian", names: "host" };
const CALENDAR_SHIFT = 2 ** 16;
const CALENDAR_MASK = 0xff;
const LOCALE_MASK = 0xffff;
const LANGUAGE_MASK = 0x3ff;
const REGION_SHIFT = 10;
const JAPANESE_LCID_LANGUAGE = 0x11;
const JAPANESE_LANGUAGE = "ja";
const ENGLISH_LANGUAGE = "en";
const GANNEN = /(?:^|-)x-gannen$/i;

/** A hex LCID's calendar; calendar 0 keeps the Japanese era for Japanese and for a locale with no region (`0`, `1`). */
function calendarOfLcid(lcid: number): TagCalendar {
  const calendar = Math.floor(lcid / CALENDAR_SHIFT) & CALENDAR_MASK;
  if (calendar !== 0) return BY_CALENDAR[calendar] ?? OTHER_CALENDAR;
  const locale = lcid & LOCALE_MASK;
  const keepsEra = (locale & LANGUAGE_MASK) === JAPANESE_LCID_LANGUAGE || locale >> REGION_SHIFT === 0;
  return keepsEra ? HOST : GREGORIAN;
}

/** A language tag's calendar: a covered language other than Japanese writes Gregorian years; Japanese
 *  and a language not covered (`ZZZ`) keep the Japanese era. */
function calendarOfLanguage(firstSection: string, tag: string): TagCalendar {
  const isEnglish = (tag.split(/[-,]/)[0] ?? "").toLowerCase() === ENGLISH_LANGUAGE;
  const language = tagLocaleOf(firstSection)?.language ?? (isEnglish ? ENGLISH_LANGUAGE : JAPANESE_LANGUAGE);
  return language === JAPANESE_LANGUAGE ? HOST : GREGORIAN;
}

/** The calendar the locale tag in `firstSection` picks; no tag and `[$-]` keep the host's. */
export function tagCalendarOf(firstSection: string): TagCalendar {
  const tag = localeTagOf(firstSection);
  if (tag === undefined || tag === "") return HOST;
  const lcid = tagLcidOf(firstSection);
  return lcid === null ? calendarOfLanguage(firstSection, tag) : calendarOfLcid(lcid);
}

/** The names a date code writes under the tag's calendar, null for English; `AM/PM` keeps the tag
 *  language's markers whoever's names the calendar writes (`[$-30409]` is `3月 … PM`). */
export function calendarNamesOf(firstSection: string): LocaleNames | null {
  const tagNames = localeNamesOf(firstSection);
  const source = tagCalendarOf(firstSection).names;
  if (source === "tag") return tagNames;
  return { ...CALENDAR_NAMES[source], meridiem: (tagNames ?? ENGLISH).meridiem };
}

/** Whether the tag asks for `元` as an era's first year (`[$-ja-JP-x-gannen]`). */
export const writesGannen = (firstSection: string): boolean => GANNEN.test(localeTagOf(firstSection) ?? "");
