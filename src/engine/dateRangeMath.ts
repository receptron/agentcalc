/**
 * Pure DATE.RANGE calculations matching pandas.date_range on the sheet's 1900 calendar.
 * Returns an ascending column of serials or a spreadsheet error. Integer milliseconds keep
 * inclusive endpoints exact even when a fractional day rounds down in the sheet.
 */

import { LAST_SERIAL, SATURDAY_AND_SUNDAY, countWorkdays } from "./date-calendar";
import { civilFromSerial, serialFromCivil, weekdayOfSerial } from "./serialCalendar";
import { SECONDS_PER_DAY, type Frequency, type MonthFrequency } from "./dateRangeFrequency";
import { CALC_ERROR, NUM_ERROR, VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "./spreadsheet-errors";

const MAX_DATES = 1_000_000;
const DAYS_PER_WEEK = 7;
const MONTHS_PER_YEAR = 12;
const MILLISECONDS_PER_SECOND = 1000;
const MILLISECONDS_PER_DAY = SECONDS_PER_DAY * MILLISECONDS_PER_SECOND;
// Only the fraction is rounded: scaling the whole serial can carry a sub-millisecond remainder past one half.
const millisecondsOf = (serial: number): number => {
  const day = Math.floor(serial);
  return day * MILLISECONDS_PER_DAY + Math.round((serial - day) * MILLISECONDS_PER_DAY);
};
const wholeDay = (milliseconds: number): number => Math.floor(milliseconds / MILLISECONDS_PER_DAY);
const inCalendar = (serial: number): boolean => serial >= 1 && serial < LAST_SERIAL + 1;
const weekday = (day: number): boolean => !SATURDAY_AND_SUNDAY.has(weekdayOfSerial(day));
type Answer = number[] | SpreadsheetError;

interface Span {
  origin: number;
  direction: number;
  end: number | undefined;
  periods: number | undefined;
}

function sequence(count: number, direction: number, at: (index: number) => number): Answer {
  if (count < 1) return CALC_ERROR;
  if (count > MAX_DATES || !inCalendar(at(0)) || !inCalendar(at(count - 1))) return NUM_ERROR;
  const values = Array.from({ length: count }, (_, index) => at(index));
  return direction === 1 ? values : values.reverse();
}

function regular(span: Span, freq: Extract<Frequency, { kind: "week" | "tick" }>): Answer {
  const { origin, direction, periods, end } = span;
  const offset = freq.kind === "week" ? ((freq.weekday - weekdayOfSerial(wholeDay(origin))) * direction + DAYS_PER_WEEK) % DAYS_PER_WEEK : 0;
  const first = origin + direction * offset * MILLISECONDS_PER_DAY;
  const seconds = freq.kind === "week" ? freq.multiple * DAYS_PER_WEEK * SECONDS_PER_DAY : freq.seconds;
  const step = seconds * MILLISECONDS_PER_SECOND;
  const count = periods ?? Math.floor(((end ?? origin) - first) / step) + 1;
  return sequence(count, direction, (index) => (first + direction * index * step) / MILLISECONDS_PER_DAY);
}

function monthIndex(day: number): number {
  const { year, month } = civilFromSerial(day);
  return year * MONTHS_PER_YEAR + month - 1;
}

function monthDay(index: number, freq: MonthFrequency): number {
  const day = serialFromCivil(0, index + 1 + (freq.last ? 1 : 0), freq.last ? 0 : 1);
  if (!freq.business || weekday(day)) return day;
  const inward = freq.last ? -1 : 1;
  return weekday(day + inward) ? day + inward : day + 2 * inward;
}

function alignedMonth(day: number, direction: number, freq: MonthFrequency): number {
  const index = monthIndex(day);
  const base = Math.floor(index / freq.months) * freq.months + (freq.last ? freq.months - 1 : 0);
  return (monthDay(base, freq) - day) * direction < 0 ? base + direction * freq.months : base;
}

function monthly(span: Span, freq: MonthFrequency): Answer {
  const { origin, direction, periods, end } = span;
  const first = alignedMonth(wholeDay(origin), direction, freq);
  const step = freq.months * freq.multiple;
  const clock = origin % MILLISECONDS_PER_DAY;
  const lastDay = wholeDay((end ?? origin) - clock);
  const last = alignedMonth(lastDay, -1, freq);
  const count = periods ?? (last < first ? 0 : Math.floor((last - first) / step) + 1);
  return sequence(count, direction, (index) => {
    const month = first + direction * index * step;
    return (monthDay(month, freq) * MILLISECONDS_PER_DAY + clock) / MILLISECONDS_PER_DAY;
  });
}

function businessCount(span: Span, multiple: number, holidays: number[]): number | SpreadsheetError {
  if (span.periods !== undefined) return span.periods;
  const first = wholeDay(span.origin);
  const last = first + wholeDay((span.end ?? span.origin) - span.origin);
  const days = countWorkdays(first, last, holidays);
  return isSpreadsheetErrorValue(days) ? days : Math.ceil(days / multiple);
}

function business(span: Span, multiple: number, holidays: number[]): Answer {
  const count = businessCount(span, multiple, holidays);
  if (isSpreadsheetErrorValue(count)) return count;
  if (count === 0) return CALC_ERROR;
  if (count > MAX_DATES) return NUM_ERROR;
  const excluded = new Set(holidays.map(Math.floor));
  const clock = span.origin % MILLISECONDS_PER_DAY;
  const result: number[] = [];
  const state = { day: wholeDay(span.origin), eligible: 0 };
  while (inCalendar(state.day)) {
    if (weekday(state.day) && !excluded.has(state.day)) {
      if (state.eligible % multiple === 0) {
        result.push((state.day * MILLISECONDS_PER_DAY + clock) / MILLISECONDS_PER_DAY);
        if (result.length === count) return span.direction === 1 ? result : result.reverse();
      }
      state.eligible += 1;
    }
    state.day += span.direction;
  }
  return NUM_ERROR;
}

/** Builds the ascending column, rolling only the supplied origin before applying the multiple. */
/** #VALUE! unless exactly two of start, end and periods are given; #NUM! for a bound outside the calendar or a bad count. */
function argumentError(start: number | undefined, end: number | undefined, periods: number | undefined): SpreadsheetError | null {
  const supplied = start ?? end;
  if (supplied === undefined || [start, end, periods].filter((value) => value !== undefined).length !== 2) return VALUE_ERROR;
  // A bound just before the calendar must not round into it.
  if (!inCalendar(supplied) || (end !== undefined && !inCalendar(end))) return NUM_ERROR;
  if (periods !== undefined && (!Number.isInteger(periods) || periods < 0 || periods > MAX_DATES)) return NUM_ERROR;
  return null;
}

export function dateRange(start: number | undefined, end: number | undefined, periods: number | undefined, freq: Frequency, holidays: number[]): Answer {
  const supplied = start ?? end;
  const error = argumentError(start, end, periods);
  if (error !== null || supplied === undefined) return error ?? VALUE_ERROR;
  const origin = millisecondsOf(supplied);
  const bound = end === undefined ? undefined : millisecondsOf(end);
  if (!inCalendar(wholeDay(origin)) || (bound !== undefined && !inCalendar(wholeDay(bound)))) return NUM_ERROR;
  if (periods === 0 || (bound !== undefined && origin > bound)) return CALC_ERROR;
  const span = { origin, direction: start === undefined ? -1 : 1, end: bound, periods };
  if (freq.kind === "business") return business(span, freq.multiple, holidays.filter(inCalendar));
  if (freq.kind === "month") return monthly(span, freq);
  return regular(span, freq);
}
