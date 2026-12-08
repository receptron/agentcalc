// Generated dates written as text, checked against a calendar computed here from Date.UTC: a
// numeric or named-month date is a day of Excel's calendar from 1900 through 9999 (1900-02-29
// included), and anything else is no date. VALUE reads the date alone as it reads the same date
// with a time after it, less the time. A failure prints the seed; rerun one with
// DATE_YEARS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseDate } from "../../src/engine/date-parser.ts";
import { readingNow, serialOfValueText } from "../../src/engine/timeText.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const GENERATED_CASES = 4000;
const FIRST_YEAR = 1900;
const LAST_YEAR = 9999;
const DAY_MS = 86_400_000;
const NOON = 0.5;
const PHANTOM_LEAP_DAY = 60;
const BOUNDARY_SHARE = 0.5;
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const BOUNDARY_YEARS = [1899, 1900, 1901, 2099, 2100, 2101, 2102, 9998, 9999, 10000];
const YEAR_SPAN = 8200;
const YEAR_START = 1880;
const MONTH_SPAN = 14;
const DAY_SPAN = 33;

const utcDay = (year: number, month: number, day: number): Date => {
  const date = new Date(Date.UTC(2000, 0, 1));
  date.setUTCFullYear(year, month - 1, day);
  return date;
};

const isGregorianDay = (year: number, month: number, day: number): boolean => {
  const date = utcDay(year, month, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

/** Excel's serial of the day, or null when its calendar has no such day. */
function expectedSerial(year: number, month: number, day: number): number | null {
  if (year < FIRST_YEAR || year > LAST_YEAR) return null;
  if (year === FIRST_YEAR && month === 2 && day === 29) return PHANTOM_LEAP_DAY;
  if (!isGregorianDay(year, month, day)) return null;
  const sinceEpoch = (utcDay(year, month, day).getTime() - utcDay(1899, 12, 30).getTime()) / DAY_MS;
  return sinceEpoch <= PHANTOM_LEAP_DAY ? sinceEpoch - 1 : sinceEpoch;
}

interface Written {
  text: string;
  year: number;
  month: number;
  day: number;
}

const randomYear = (random: Random): number => (random() < BOUNDARY_SHARE ? pick(random, BOUNDARY_YEARS) : YEAR_START + Math.floor(random() * YEAR_SPAN));

function writtenDate(random: Random): Written {
  const [year, day] = [randomYear(random), Math.floor(random() * DAY_SPAN)];
  const month = Math.floor(random() * MONTH_SPAN);
  const name = MONTH_NAMES[month - 1];
  const forms = [`${year}-${month}-${day}`, `${year}/${month}/${day}`];
  if (name !== undefined) forms.push(`${name} ${day}, ${year}`, `${day} ${name} ${year}`);
  return { text: pick(random, forms), year, month, day };
}

describe("date text — every year of Excel's calendar, generated", () => {
  const seed = Number(process.env.DATE_YEARS_SEED ?? Date.now() % 1_000_000);
  const random = seededRandom(seed);
  const reading = readingNow(false, new Date(Date.UTC(2026, 0, 1)));

  it(`reads a date as Excel's calendar has it, alone or with a time (seed ${seed})`, () => {
    Array.from({ length: GENERATED_CASES }, () => writtenDate(random)).forEach(({ text, year, month, day }) => {
      const expected = expectedSerial(year, month, day);
      assert.equal(parseDate(text), expected, `parseDate(${JSON.stringify(text)}), seed ${seed}`);
      assert.equal(serialOfValueText(text, reading), expected, `VALUE(${JSON.stringify(text)}), seed ${seed}`);
      const withTime = serialOfValueText(`${text} 12:00`, reading);
      assert.equal(withTime, expected === null ? withTime : expected + NOON, `VALUE(${JSON.stringify(`${text} 12:00`)}), seed ${seed}`);
    });
  });
});
