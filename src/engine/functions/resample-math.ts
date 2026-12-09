/**
 * The rules of RESAMPLE, as pandas' `resample(rule)` bins dates: a regular grid of periods from the first
 * date's period to the last date's, each date in exactly one, and each period labelled as pandas labels
 * it. Dates are serial days; fixed lengths are counted in whole milliseconds from midnight of the first
 * date's day, calendar periods on Excel's calendar (serialCalendar.ts).
 */

import { NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { civilFromSerial, serialFromCivil, weekdayOfSerial } from "../serialCalendar";

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;
const DAYS_PER_WEEK = 7;
const MONTHS_PER_YEAR = 12;
/** More periods than a sheet has rows cannot be laid out. */
export const MAX_PERIODS = 1_048_576;

const FIXED_MILLISECONDS = new Map<string, number>([
  ["D", MS_PER_DAY],
  ["d", MS_PER_DAY],
  ["h", MS_PER_HOUR],
  ["min", MS_PER_MINUTE],
  ["s", MS_PER_SECOND],
  ["ms", 1],
]);
const MONTHS_PER_PERIOD = new Map<string, number>([
  ["M", 1],
  ["Q", 3],
  ["Y", MONTHS_PER_YEAR],
]);
/** pandas' weekday anchors in the order of Excel's weekdays (0 = Sunday). */
const DAY_CODES = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const MONTH_CODES = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const RULE_TEXT = /^(\d*)(D|d|h|min|ms|s|W|MS|ME|QS|QE|YS|YE)(?:-([A-Z]{3}))?$/;

/** The rule as pandas reads its letters: `min` in any case, and a week (`w`, `W-mon`) in any case; every
 *  other alias only as written (`"ms"` is milliseconds, `"MS"` month starts, `"me"` nothing). */
function canonicalRule(text: string): string {
  const week = /^(\d*)[Ww](-[A-Za-z]{3})?$/.exec(text);
  if (week) return `${week[1] ?? ""}W${(week[2] ?? "").toUpperCase()}`;
  return text.replace(/^(\d*)min$/i, "$1min");
}

/** A rule as read: fixed lengths in milliseconds, weeks ending on a weekday, or runs of months. */
export type PeriodRule =
  | { kind: "fixed"; stepMs: number }
  | { kind: "week"; endWeekday: number; stepDays: number }
  | { kind: "month"; monthsPer: number; startMonth: number; stepMonths: number; labelEnd: boolean };

const modulo = (value: number, divisor: number): number => ((value % divisor) + divisor) % divisor;

/** Weeks, or months, quarters and years, with their anchor (`W-MON`, `QS-FEB`, `YE-MAR`). */
function calendarRule(unit: string, multiple: number, anchor: string | undefined): PeriodRule | null {
  if (unit === "W") {
    const endWeekday = DAY_CODES.indexOf(anchor ?? "SUN");
    return endWeekday === -1 ? null : { kind: "week", endWeekday, stepDays: DAYS_PER_WEEK * multiple };
  }
  const monthsPer = MONTHS_PER_PERIOD.get(unit.charAt(0)) ?? 1;
  const labelEnd = unit.endsWith("E");
  if (monthsPer === 1 && anchor !== undefined) return null;
  const anchorMonth = MONTH_CODES.indexOf(anchor ?? (labelEnd ? "DEC" : "JAN"));
  if (anchorMonth === -1) return null;
  const startMonth = labelEnd ? modulo(anchorMonth + 1, MONTHS_PER_YEAR) : anchorMonth;
  return { kind: "month", monthsPer, startMonth, stepMonths: monthsPer * multiple, labelEnd };
}

/** pandas' Timedelta is a signed 64-bit count of nanoseconds; a longer fixed period raises there. */
const NANOSECONDS_PER_MILLISECOND = 1_000_000;
const PANDAS_LONGEST_TIMEDELTA_MS = 2 ** 63 / NANOSECONDS_PER_MILLISECOND;

/** pandas' offset alias, an optional whole multiple first (`"7D"`, `"W-MON"`, `"2MS"`, `"QE-NOV"`), or null. */
export function periodRule(text: string): PeriodRule | null {
  const match = RULE_TEXT.exec(canonicalRule(text));
  if (!match) return null;
  const [, written = "", unit = "", anchor] = match;
  const multiple = written === "" ? 1 : Number(written);
  if (!Number.isSafeInteger(multiple) || multiple < 1) return null;
  const fixed = FIXED_MILLISECONDS.get(unit);
  if (fixed === undefined) return calendarRule(unit, multiple, anchor);
  const stepMs = fixed * multiple;
  return anchor === undefined && stepMs <= PANDAS_LONGEST_TIMEDELTA_MS ? { kind: "fixed", stepMs } : null;
}

/** Where each date falls, and each period's label, for periods counted from the first date's. */
interface PeriodGrid {
  periodOf: (serial: number) => number;
  labelOf: (period: number) => number;
}

/** Fixed lengths from midnight of the first date's day (pandas' origin "start_day"), labelled by their start. */
function fixedGrid(stepMs: number, first: number): PeriodGrid {
  const originMs = Math.floor(first) * MS_PER_DAY;
  return {
    periodOf: (serial) => Math.floor((Math.round(serial * MS_PER_DAY) - originMs) / stepMs),
    labelOf: (period) => (originMs + period * stepMs) / MS_PER_DAY,
  };
}

/** Weeks labelled by their last day, the first ending on the first anchor day on or after the first date. */
function weekGrid(endWeekday: number, stepDays: number, first: number): PeriodGrid {
  const firstDay = Math.floor(first);
  const firstEnd = firstDay + modulo(endWeekday - weekdayOfSerial(firstDay), DAYS_PER_WEEK);
  return {
    periodOf: (serial) => Math.ceil((Math.floor(serial) - firstEnd) / stepDays),
    labelOf: (period) => firstEnd + period * stepDays,
  };
}

const monthIndex = (serial: number): number => {
  const { year, month } = civilFromSerial(Math.floor(serial));
  return year * MONTHS_PER_YEAR + month - 1;
};
const firstDayOfMonth = (index: number): number => serialFromCivil(Math.floor(index / MONTHS_PER_YEAR), modulo(index, MONTHS_PER_YEAR) + 1, 1);

/** Runs of months: a start-labelled run counts on from the first date's period start, an end-labelled one
 *  back from its end, as pandas anchors `2MS` and `3ME`. */
function monthGrid(rule: Extract<PeriodRule, { kind: "month" }>, first: number): PeriodGrid {
  const firstIndex = monthIndex(first);
  const periodStart = firstIndex - modulo(firstIndex - rule.startMonth, rule.monthsPer);
  const base = rule.labelEnd ? periodStart + rule.monthsPer - rule.stepMonths : periodStart;
  return {
    periodOf: (serial) => Math.floor((monthIndex(serial) - base) / rule.stepMonths),
    labelOf: (period) => (rule.labelEnd ? firstDayOfMonth(base + (period + 1) * rule.stepMonths) - 1 : firstDayOfMonth(base + period * rule.stepMonths)),
  };
}

function gridFor(rule: PeriodRule, first: number): PeriodGrid {
  if (rule.kind === "fixed") return fixedGrid(rule.stepMs, first);
  return rule.kind === "week" ? weekGrid(rule.endWeekday, rule.stepDays, first) : monthGrid(rule, first);
}

/** Every period from the first date's to the last date's: its label, and the rows in it, by date (rows of
 *  one date in their order), as pandas sorts by the dates before it aggregates. */
export interface Periods {
  labels: number[];
  members: number[][];
}

/** The dates binned by the rule: #VALUE! for a rule that is none, #NUM! for a date before 0 or more
 *  periods than a sheet has rows. */
// A date is read to the millisecond, as DAY, MONTH and TEXT read it and pandas holds it, so a time a fraction
// of a millisecond before midnight falls in the next day's period.
const toWholeMillisecond = (serial: number): number => Math.round(serial * MS_PER_DAY) / MS_PER_DAY;

export function resamplePeriods(givenDates: readonly number[], ruleText: string): Periods | SpreadsheetError {
  const rule = periodRule(ruleText);
  if (rule === null) return VALUE_ERROR;
  if (givenDates.length === 0 || givenDates.some((date) => !Number.isFinite(date) || date < 0)) return NUM_ERROR;
  const dates = givenDates.map(toWholeMillisecond);
  const grid = gridFor(
    rule,
    dates.reduce((least, date) => Math.min(least, date)),
  );
  const periods = dates.map((date) => grid.periodOf(date) + 0);
  const firstPeriod = periods.reduce((least, period) => Math.min(least, period));
  const count = periods.reduce((most, period) => Math.max(most, period)) - firstPeriod + 1;
  if (count > MAX_PERIODS) return NUM_ERROR;
  const members = Array.from({ length: count }, (): number[] => []);
  const byDate = [...dates.keys()].toSorted((left, right) => (dates[left] ?? 0) - (dates[right] ?? 0) || left - right);
  byDate.forEach((row) => members[(periods[row] ?? firstPeriod) - firstPeriod]?.push(row));
  return { labels: Array.from({ length: count }, (_, offset) => grid.labelOf(firstPeriod + offset)), members };
}
