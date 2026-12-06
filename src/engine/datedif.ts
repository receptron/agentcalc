/**
 * DATEDIF — complete elapsed time between two dates, in a chosen unit.
 *
 * Pure: two Excel serials and a unit in, a number (or a formula error value)
 * out. Each date's time of day is dropped (0.9999999 is serial 0, as Excel
 * counts it), so every unit counts whole days on Excel's calendar (serialCalendar.ts).
 */

import { civilFromSerial, excelDaysInMonth, serialFromCivil, type CivilDay } from "./serialCalendar";
import { isExcelDate } from "./dayCount";
import { NUM_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

const MONTHS_PER_YEAR = 12;

interface DatedifSpan {
  startDay: number;
  endDay: number;
  start: CivilDay;
  end: CivilDay;
}

const monthsApart = ({ start, end }: DatedifSpan): number => (end.year - start.year) * MONTHS_PER_YEAR + end.month - start.month;
const dayNotReached = ({ start, end }: DatedifSpan): boolean => end.day < start.day;
/** Complete months: back off one when the end has not reached the start's day of the month. */
const completeMonths = (span: DatedifSpan): number => monthsApart(span) - (dayNotReached(span) ? 1 : 0);

/** The days of the month before `day`'s month, on Excel's calendar. */
function daysInMonthBefore({ year, month }: CivilDay): number {
  const previous = month === 1 ? { year: year - 1, month: MONTHS_PER_YEAR } : { year, month: month - 1 };
  return excelDaysInMonth(previous.year, previous.month);
}

/** "MD": the end's day minus the start's, plus the days of the month before the end's when that is
 *  negative. Excel's own rule: it can be negative (31 January to 1 March is -2 in 1901). */
const daysPastMonths = ({ start, end }: DatedifSpan): number => end.day - start.day + (end.day < start.day ? daysInMonthBefore(end) : 0);

/** "YD": days from the start's month and day in the end's year (the year before, when that falls
 *  after the end) to the end. */
function daysIgnoringYears({ start, end, endDay }: DatedifSpan): number {
  const sameYear = endDay - serialFromCivil(end.year, start.month, start.day);
  return sameYear < 0 ? endDay - serialFromCivil(end.year - 1, start.month, start.day) : sameYear;
}

const UNIT_RULES: Readonly<Record<string, (span: DatedifSpan) => number>> = {
  Y: (span) => Math.floor(completeMonths(span) / MONTHS_PER_YEAR),
  M: completeMonths,
  D: ({ startDay, endDay }) => endDay - startDay,
  MD: daysPastMonths,
  YM: (span) => ((completeMonths(span) % MONTHS_PER_YEAR) + MONTHS_PER_YEAR) % MONTHS_PER_YEAR,
  YD: daysIgnoringYears,
};

/** Complete `unit`s between two dates, matched case-insensitively among Y / M / D / MD / YM / YD.
 *  #NUM! for another unit, a date outside Excel's dates, or a start whose day is after the end's. */
export function computeDatedif(startSerial: number, endSerial: number, unit: string): number | SpreadsheetError {
  const rule = UNIT_RULES[unit.toUpperCase()];
  if (rule === undefined || !isExcelDate(startSerial) || !isExcelDate(endSerial)) return NUM_ERROR;
  const [startDay, endDay] = [Math.floor(startSerial), Math.floor(endSerial)];
  if (startDay > endDay) return NUM_ERROR;
  return rule({ startDay, endDay, start: civilFromSerial(startDay), end: civilFromSerial(endDay) });
}
