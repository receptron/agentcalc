/**
 * Date Utility Functions: the month and day names, and a JS Date as a serial. Serials and calendar
 * days convert in serialCalendar.ts, which follows Excel's 1900 date system.
 */

import { serialFromCivil } from "./serialCalendar";

const SECONDS_PER_DAY = 24 * 60 * 60;
const MS_PER_SECOND = 1000;
const MS_PER_DAY = SECONDS_PER_DAY * MS_PER_SECOND;

/** The serial of a JS Date, read in UTC: its day as Excel numbers it, plus its time of day. */
export const dateToSerial = (date: Date): number => {
  const timeOfDay = (((date.getTime() % MS_PER_DAY) + MS_PER_DAY) % MS_PER_DAY) / MS_PER_DAY;
  return serialFromCivil(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()) + timeOfDay;
};

/** A name list that always has a first entry, so a formatter can fall back to it
 *  when a date is unreadable and its month/weekday index comes out NaN. */
export type NameList = readonly [string, ...string[]];

/**
 * Month names for formatting
 */
export const MONTH_NAMES_SHORT: NameList = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const MONTH_NAMES_FULL: NameList = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/**
 * Day names for formatting
 */
export const DAY_NAMES_SHORT: NameList = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const DAY_NAMES_FULL: NameList = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
