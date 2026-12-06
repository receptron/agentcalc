/**
 * Serials and calendar days in Excel's 1900 date system. Serial 1 is 1900-01-01 and, as Lotus 1-2-3
 * did, serial 60 is a 1900-02-29 that never was, so serials 1–59 sit one day later on the real
 * calendar than the same count from 61 (1900-03-01) on; serial 0 is "1900-01-00". Pure integer
 * arithmetic (Howard Hinnant's days-from-civil, public domain), so any whole serial converts.
 */

const DAYS_PER_ERA = 146097;
const YEARS_PER_ERA = 400;
const CIVIL_EPOCH_SHIFT = 719468;
const MONTHS_PER_YEAR = 12;
const FEBRUARY = 2;
const SECONDS_PER_DAY = 86400;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_MINUTE = 60;
const DAYS_PER_WEEK = 7;
/** Excel calls serial 1 a Sunday, so serial 0 is a Saturday. */
const WEEKDAY_OF_SERIAL_ZERO = 6;

/** The year Excel's serials start in, which has a 29 February. */
export const FIRST_YEAR = 1900;
/** Excel's 1900-02-29. */
export const PHANTOM_LEAP_DAY = 60;
/** 1900-03-01, the first serial that counts real days only. */
const FIRST_REAL_COUNT = 61;

/** A calendar day; `day` is 0 for serial 0, Excel's "1900-01-00". */
export interface CivilDay {
  year: number;
  month: number;
  day: number;
}

const floorDiv = (numerator: number, denominator: number): number => Math.floor(numerator / denominator);

/** Days since 1970-01-01 of a proleptic Gregorian date, month 1–12; a day past the month's end rolls on. */
export function daysFromCivil(civilYear: number, month: number, day: number): number {
  const year = civilYear - (month <= FEBRUARY ? 1 : 0);
  const era = floorDiv(year, YEARS_PER_ERA);
  const yearOfEra = year - era * YEARS_PER_ERA;
  const dayOfYear = Math.trunc((153 * (month + (month > FEBRUARY ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.trunc(yearOfEra / 4) - Math.trunc(yearOfEra / 100) + dayOfYear;
  return era * DAYS_PER_ERA + dayOfEra - CIVIL_EPOCH_SHIFT;
}

/** The proleptic Gregorian date of a count of days since 1970-01-01. */
export function civilFromDays(epochDays: number): CivilDay {
  const shifted = epochDays + CIVIL_EPOCH_SHIFT;
  const era = floorDiv(shifted, DAYS_PER_ERA);
  const dayOfEra = shifted - era * DAYS_PER_ERA;
  const yearOfEra = Math.trunc((dayOfEra - Math.trunc(dayOfEra / 1460) + Math.trunc(dayOfEra / 36524) - Math.trunc(dayOfEra / 146096)) / 365);
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.trunc(yearOfEra / 4) - Math.trunc(yearOfEra / 100));
  const monthIndex = Math.trunc((5 * dayOfYear + 2) / 153);
  const month = monthIndex + (monthIndex < 10 ? 3 : -9);
  return { year: yearOfEra + era * YEARS_PER_ERA + (month <= FEBRUARY ? 1 : 0), month, day: dayOfYear - Math.trunc((153 * monthIndex + 2) / 5) + 1 };
}

/** Days since 1970-01-01 of 1899-12-30, from which the real days from 1900-03-01 on are counted. */
const REAL_COUNT_EPOCH = daysFromCivil(1899, 12, 30);

/** The serial of a real day, counted from 1899-12-30: one lower before 1900-03-01. */
const serialOfRealCount = (count: number): number => (count < FIRST_REAL_COUNT ? count - 1 : count);

/** The serial of `year`-`month`-`day`, the month rolling into the years and the day added to the
 *  serial of the month's first, so 1900-02-29 and 1900-03-00 are 60. Whole numbers in. */
export function serialFromCivil(year: number, month: number, day: number): number {
  const monthCount = year * MONTHS_PER_YEAR + (month - 1);
  const wholeYear = floorDiv(monthCount, MONTHS_PER_YEAR);
  const wholeMonth = monthCount - wholeYear * MONTHS_PER_YEAR + 1;
  return serialOfRealCount(daysFromCivil(wholeYear, wholeMonth, 1) - REAL_COUNT_EPOCH) + day - 1;
}

/** The calendar day of a whole serial as Excel's day counts read it (DAYS360 and the bond
 *  functions): 60 is 1900-02-29 and 0 is 1899-12-31. */
export function dayCountCivil(serial: number): CivilDay {
  if (serial === PHANTOM_LEAP_DAY) return { year: FIRST_YEAR, month: FEBRUARY, day: 29 };
  const realCount = serial < PHANTOM_LEAP_DAY ? serial + 1 : serial;
  return civilFromDays(realCount + REAL_COUNT_EPOCH);
}

/** The calendar day of a whole serial as Excel labels it (YEAR, MONTH, DAY, TEXT): 60 is 1900-02-29
 *  and 0 is 1900-01-00. */
export const civilFromSerial = (serial: number): CivilDay => (serial === 0 ? { year: FIRST_YEAR, month: 1, day: 0 } : dayCountCivil(serial));

/** Days in a month of the Gregorian calendar, as Excel's month arithmetic (EDATE, EOMONTH) counts them. */
export const daysInMonth = (year: number, month: number): number => daysFromCivil(year, month + 1, 1) - daysFromCivil(year, month, 1);

/** Days in a month of Excel's calendar, whose February 1900 has 29 (DATE, DAYS360 and DATEDIF label by it). */
export const excelDaysInMonth = (year: number, month: number): number =>
  year === FIRST_YEAR && month === FEBRUARY ? daysInMonth(year, month) + 1 : daysInMonth(year, month);

/** Whether a written date is a day of Excel's calendar: a real day, or 1900-02-29. */
export const isExcelCalendarDay = (year: number, month: number, day: number): boolean =>
  month >= 1 && month <= MONTHS_PER_YEAR && day >= 1 && day <= excelDaysInMonth(year, month);

/** Excel's weekday of a serial, 0 = Sunday: counted off the serial, so serials 0–60 are a day off the real calendar. */
export const weekdayOfSerial = (serial: number): number => (((Math.floor(serial) + WEEKDAY_OF_SERIAL_ZERO) % DAYS_PER_WEEK) + DAYS_PER_WEEK) % DAYS_PER_WEEK;

/** A serial's calendar day, weekday and clock, the time rounded to the second (23:59:59.6 is the next day). */
export interface SerialMoment extends CivilDay {
  weekday: number;
  hour: number;
  minute: number;
  second: number;
}

/** The seconds into its day of a serial's time, rounded to the second: 86400 for 23:59:59.6. */
const roundedSeconds = (serial: number): number => Math.round((serial - Math.floor(serial)) * SECONDS_PER_DAY);

/** The day of a serial read to the second, as DAYS360 and the clock functions read it:
 *  45000.9999999 is 45001. */
export const daySerialToTheSecond = (serial: number): number => Math.floor(serial) + Math.floor(roundedSeconds(serial) / SECONDS_PER_DAY);

export function serialMoment(serial: number): SerialMoment {
  const day = daySerialToTheSecond(serial);
  const clock = roundedSeconds(serial) % SECONDS_PER_DAY;
  return {
    ...civilFromSerial(day),
    weekday: weekdayOfSerial(day),
    hour: Math.floor(clock / SECONDS_PER_HOUR),
    minute: Math.floor((clock % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE),
    second: clock % SECONDS_PER_MINUTE,
  };
}
