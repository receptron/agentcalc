/**
 * The Japanese era and weekday text Excel ja-JP writes for the date codes `g`, `e` and `aaa`.
 * Pure: a calendar day in, text out.
 */

import type { CivilDay } from "./serialCalendar";

interface Era {
  name: string;
  initial: string;
  /** The first day of the era, as year * 10000 + month * 100 + day. */
  start: number;
  firstYear: number;
}

const MEIJI: Era = { name: "明治", initial: "M", start: 18681023, firstYear: 1868 };
// Newest first. Excel's dates begin in 1900, so every date it holds falls in one of these.
const ERAS: readonly Era[] = [
  { name: "令和", initial: "R", start: 20190501, firstYear: 2019 },
  { name: "平成", initial: "H", start: 19890108, firstYear: 1989 },
  { name: "昭和", initial: "S", start: 19261225, firstYear: 1926 },
  { name: "大正", initial: "T", start: 19120730, firstYear: 1912 },
  MEIJI,
];
const YEAR_PLACE = 10000;
const MONTH_PLACE = 100;
const INITIAL_WIDTH = 1;
const KANJI_WIDTH = 2;
const PADDED_YEAR_WIDTH = 2;
const WEEKDAY_KANJI = ["日", "月", "火", "水", "木", "金", "土"];
const FULL_WEEKDAY_WIDTH = 4;
const WEEKDAY_SUFFIX = "曜日";
const GANNEN = "元";

const dayKey = (day: CivilDay): number => day.year * YEAR_PLACE + day.month * MONTH_PLACE + day.day;

const eraOf = (day: CivilDay): Era => ERAS.find((era) => dayKey(day) >= era.start) ?? MEIJI;

/** The era name of `day` as `g` (initial), `gg` (first kanji) or `ggg` and longer (full name) write it. */
export function eraName(day: CivilDay, width: number): string {
  const era = eraOf(day);
  if (width <= INITIAL_WIDTH) return era.initial;
  return width === KANJI_WIDTH ? era.name.charAt(0) : era.name;
}

/** The year of `day` in its era (the first year is 1), as `e` writes it, or `ee` and longer, padded to two digits. */
export function eraYear(day: CivilDay, width: number): string {
  const year = String(day.year - eraOf(day).firstYear + 1);
  return width >= PADDED_YEAR_WIDTH ? year.padStart(PADDED_YEAR_WIDTH, "0") : year;
}

/** The era year as `[$-ja-JP-x-gannen]` writes it after an era name: `元` for the first year, else as `eraYear`. */
export function gannenEraYear(day: CivilDay, width: number): string {
  return eraYear(day, 1) === "1" ? GANNEN : eraYear(day, width);
}

/** The Japanese weekday, 0 = Sunday: `aaa` writes its kanji (`月`), `aaaa` and longer the full name (`月曜日`). */
export function japaneseWeekday(weekday: number, width: number): string {
  const kanji = WEEKDAY_KANJI[weekday] ?? "";
  return width >= FULL_WEEKDAY_WIDTH ? `${kanji}${WEEKDAY_SUFFIX}` : kanji;
}
