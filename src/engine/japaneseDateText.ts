/**
 * Dates and times written in Japanese, as Excel's ja-JP reading takes them: an era date
 * (`令和6年4月1日`, or by its letter `R6.4.1`, `R6/4/1`; the era's first year is 1, and a year past
 * the era's end still counts on from its start), a year, month and day (`2024年1月2日`, leading
 * zeros allowed) or a month and day in the current year (`1月2日`), and a time in hours and minutes,
 * perhaps seconds (`8時30分`, `8時30分15秒`). Pure.
 */

import { serialOfWrittenDay } from "./writtenDateParts";

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_DAY = 86400;
const LAST_HOUR = 23;
const LAST_MINUTE = 59;

/** The Gregorian year each era's first year falls in. */
const ERA_FIRST_YEARS: Readonly<Record<string, number>> = { 明治: 1868, 大正: 1912, 昭和: 1926, 平成: 1989, 令和: 2019 };
const ERA_OF_LETTER: Readonly<Record<string, string>> = { M: "明治", T: "大正", S: "昭和", H: "平成", R: "令和" };

const ERA_DATE = /^(明治|大正|昭和|平成|令和)(\d{1,2})年(\d{1,2})月(\d{1,2})日$/;
const ERA_LETTER_DATE = /^([MTSHR])(\d{1,2})([./])(\d{1,2})\3(\d{1,2})$/;
const MONTH_DAY = /^(?:(\d{4})年)?(\d+)月(\d+)日$/;
const KANJI_TIME = /^(\d{1,2})時(\d{1,2})分(?:(\d{1,2})秒)?$/;

/** The era, its year, the month and the day of an era date written in kanji or by the era's letter. */
function eraParts(text: string): [string, string, string, string] {
  const [, era = "", eraYear = "", month = "", day = ""] = ERA_DATE.exec(text) ?? [];
  if (era !== "") return [era, eraYear, month, day];
  const [, letter = "", letterYear = "", , letterMonth = "", letterDay = ""] = ERA_LETTER_DATE.exec(text) ?? [];
  return [ERA_OF_LETTER[letter] ?? "", letterYear, letterMonth, letterDay];
}

function eraDateSerial(text: string): number | null {
  const [era, eraYear, month, day] = eraParts(text);
  const firstYear = ERA_FIRST_YEARS[era];
  if (firstYear === undefined || Number(eraYear) < 1) return null;
  return serialOfWrittenDay(firstYear + Number(eraYear) - 1, Number(month), Number(day));
}

/** The serial of the Japanese date `text` is, or null when it is none. */
export function japaneseDateSerial(text: string, currentYear: number): number | null {
  const [, year = "", month = "", day = ""] = MONTH_DAY.exec(text) ?? [];
  if (month === "") return eraDateSerial(text);
  return serialOfWrittenDay(year === "" ? currentYear : Number(year), Number(month), Number(day));
}

/** The fraction of a day the Japanese time `text` is, or null when it is none or a part is out of range. */
export function japaneseTimeFraction(text: string): number | null {
  const [, hour = "", minute = "", second = "0"] = KANJI_TIME.exec(text) ?? [];
  if (hour === "") return null;
  const [hours, minutes, seconds] = [Number(hour), Number(minute), Number(second)];
  if (hours > LAST_HOUR || minutes > LAST_MINUTE || seconds > LAST_MINUTE) return null;
  return (hours * SECONDS_PER_HOUR + minutes * SECONDS_PER_MINUTE + seconds) / SECONDS_PER_DAY;
}
