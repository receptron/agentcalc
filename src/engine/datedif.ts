/**
 * DATEDIF — complete elapsed time between two dates, in a chosen unit.
 *
 * Pure: two Excel serials and a unit in, a number (or a formula error value)
 * out. The unit branches each have their own boundary handling (month-end
 * borrowing, year wraparound), which is exactly what makes them worth testing
 * apart from the handler that reads the arguments.
 */

import { excelDaysInMonth, serialFromCivil, serialMoment, type SerialMoment } from "./serialCalendar";
import { NUM_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

const SECONDS_PER_DAY = 24 * 60 * 60;
const SECONDS_PER_HOUR = 60 * 60;
const SECONDS_PER_MINUTE = 60;
const MONTHS_PER_YEAR = 12;

/** The serial of the day `months` months after `moment`'s, its day clamped to the target month's
 *  length on Excel's calendar, so adding a month to Jan 30 lands on the last day of a shorter month. */
function monthsOnClamped(moment: SerialMoment, months: number): number {
  const monthIndex = moment.month - 1 + months;
  const year = moment.year + Math.floor(monthIndex / MONTHS_PER_YEAR);
  const month = (((monthIndex % MONTHS_PER_YEAR) + MONTHS_PER_YEAR) % MONTHS_PER_YEAR) + 1;
  return serialFromCivil(year, month, Math.min(moment.day, excelDaysInMonth(year, month)));
}

const dayOfMoment = (moment: SerialMoment): number => serialFromCivil(moment.year, moment.month, moment.day);
const secondOfDay = (moment: SerialMoment): number => moment.hour * SECONDS_PER_HOUR + moment.minute * SECONDS_PER_MINUTE + moment.second;

/** "YD": whole days from the start's month and day in the end's year (the year before, when that
 *  falls after the end) to the end, times of day included. */
function daysIgnoringYears(start: SerialMoment, end: SerialMoment): number {
  const secondsTo = (year: number): number =>
    (dayOfMoment(end) - serialFromCivil(year, start.month, start.day)) * SECONDS_PER_DAY + secondOfDay(end) - secondOfDay(start);
  const sameYear = secondsTo(end.year);
  return Math.floor((sameYear < 0 ? secondsTo(end.year - 1) : sameYear) / SECONDS_PER_DAY);
}

/** Complete `unit`s between two dates, or `#NUM!` when start is after end or
 *  the unit is not one of Y / M / D / MD / YM / YD. `unit` is matched
 *  case-insensitively. Days are labelled on Excel's calendar (serialCalendar.ts). */
export function computeDatedif(startSerial: number, endSerial: number, unit: string): number | SpreadsheetError {
  if (startSerial > endSerial) return NUM_ERROR;

  const startDate = serialMoment(startSerial);
  const endDate = serialMoment(endSerial);

  const yearDiff = endDate.year - startDate.year;
  const monthDiff = endDate.month - startDate.month;
  const dayDiff = endDate.day - startDate.day;

  switch (unit.toUpperCase()) {
    case "Y": {
      // Complete years: back off one if the end has not yet reached the
      // start's month-and-day within its year.
      const years = yearDiff;
      return monthDiff < 0 || (monthDiff === 0 && dayDiff < 0) ? years - 1 : years;
    }

    case "M": {
      // Complete months, backing off one when the day-of-month has not been reached.
      const months = yearDiff * MONTHS_PER_YEAR + monthDiff;
      return dayDiff < 0 ? months - 1 : months;
    }

    case "D":
      return Math.floor(endSerial - startSerial);

    case "MD": {
      // Days left after the complete months "M" counts, anchored on start plus those months so
      // start + M months + MD days == end. Whole days only: `end` may carry a time of day.
      const completeMonths = yearDiff * MONTHS_PER_YEAR + monthDiff - (dayDiff < 0 ? 1 : 0);
      return dayOfMoment(endDate) - monthsOnClamped(startDate, completeMonths);
    }

    case "YM": {
      // Month difference, ignoring years — wraps into 0..11.
      const ym = dayDiff < 0 ? monthDiff - 1 : monthDiff;
      return ym < 0 ? ym + MONTHS_PER_YEAR : ym;
    }

    case "YD":
      return daysIgnoringYears(startDate, endDate);

    default:
      return NUM_ERROR;
  }
}
