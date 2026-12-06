/**
 * The calendar arithmetic behind FORECAST.ETS's monthly timelines: serial ↔ (year, month, day), steps of
 * whole months, the walk to the month-step node nearest a time, and where a target falls on a calendar grid.
 * Ported from formulon's `src/eval/ets_calendar.cpp` and the calendar branch of `target_position` in
 * `src/eval/ets_series.cpp` (Apache-2.0, https://github.com/libraz/formulon).
 */

import { NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { compareBits, divZero, toUint32 } from "./etsBits";

const MAX_DATE_SERIAL = 2958465;
const MAX_WHOLE_COUNT = 2 ** 53;
const MONTHS_PER_YEAR = 12;
const DAYS_PER_ERA = 146097;
const YEARS_PER_ERA = 400;
const CIVIL_EPOCH_SHIFT = 719468;

/** A date as (year, month, day); a day past the month's end rolls into the next month. */
export interface Ymd {
  year: number;
  month: number;
  day: number;
}

export const floorDiv = (numerator: number, denominator: number): number => Math.floor(numerator / denominator);

/** v truncated toward zero, or null at or past 2^53 in size. */
export const wholeCount = (value: number): number | null => (Math.abs(value) < MAX_WHOLE_COUNT ? Math.trunc(value) : null);

/** Days since 1970-01-01 of a proleptic Gregorian date. */
function daysFromCivil(civilYear: number, month: number, day: number): number {
  const year = civilYear - (month <= 2 ? 1 : 0);
  const era = floorDiv(year, YEARS_PER_ERA);
  const yearOfEra = year - era * YEARS_PER_ERA;
  const dayOfYear = Math.trunc((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.trunc(yearOfEra / 4) - Math.trunc(yearOfEra / 100) + dayOfYear;
  return era * DAYS_PER_ERA + dayOfEra - CIVIL_EPOCH_SHIFT;
}

function civilFromDays(epochDays: number): Ymd {
  const shifted = epochDays + CIVIL_EPOCH_SHIFT;
  const era = floorDiv(shifted, DAYS_PER_ERA);
  const dayOfEra = shifted - era * DAYS_PER_ERA;
  const yearOfEra = Math.trunc((dayOfEra - Math.trunc(dayOfEra / 1460) + Math.trunc(dayOfEra / 36524) - Math.trunc(dayOfEra / 146096)) / 365);
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.trunc(yearOfEra / 4) - Math.trunc(yearOfEra / 100));
  const monthIndex = Math.trunc((5 * dayOfYear + 2) / 153);
  const month = monthIndex + (monthIndex < 10 ? 3 : -9);
  return { year: yearOfEra + era * YEARS_PER_ERA + (month <= 2 ? 1 : 0), month, day: dayOfYear - Math.trunc((153 * monthIndex + 2) / 5) + 1 };
}

// Serial 0 is 1899-12-30.
const SPREADSHEET_EPOCH_DAYS = daysFromCivil(1899, 12, 30);

const serialOf = (date: Ymd): number => daysFromCivil(date.year, date.month, 1) - SPREADSHEET_EPOCH_DAYS + (date.day - 1);

/** Whether `serial` is a date: not negative (nor -0) and at most 9999-12-31. */
export const isDateSerial = (serial: number): boolean => compareBits(serial, 0) !== -1 && toUint32(serial) <= MAX_DATE_SERIAL;

/** The date of a serial whose whole part is below 2^53 in size. */
export const ymdOf = (serial: number): Ymd => civilFromDays(Math.trunc(Math.floor(serial)) + SPREADSHEET_EPOCH_DAYS);

/** Moves `date`'s (year, month) by `delta` months in place, keeping its day, and answers the serial. */
export function addMonths(date: Ymd, delta: number): number {
  const total = date.year * MONTHS_PER_YEAR + (date.month + delta) - 1;
  date.year = floorDiv(total, MONTHS_PER_YEAR);
  date.month = total - date.year * MONTHS_PER_YEAR + 1;
  return serialOf(date);
}

/** The month-step node nearest `to` walking from `from`, `months` a step, and the signed number of steps. */
export function monthWalk(months: number, from: number, to: number): { node: number; count: number } | SpreadsheetError {
  if (months <= 0) return VALUE_ERROR;
  const [delta, sign] = compareBits(from, to) === -1 ? [months, 1] : [-months, -1];
  const date = ymdOf(from);
  const walk = { node: from, count: 0, distance: Math.abs(from - to) };
  for (;;) {
    const next = addMonths(date, delta);
    const distance = Math.abs(next - to);
    if (compareBits(distance, walk.distance) >= 0) return { node: walk.node, count: walk.count };
    Object.assign(walk, { node: next, count: walk.count + sign, distance });
  }
}

/** A target's place on a grid: steps past the last node, and whether it falls between two nodes. */
export interface GridPlace {
  position: number;
  interpolated: boolean;
}

/** The first node at or before `target` stepping from `date` by `months`, and its step count from the last node. */
function nodeAtOrBefore(date: Ymd, months: number, target: number): { node: number; steps: number } {
  const at = ymdOf(target);
  const place = { steps: 0, node: 0 };
  place.steps = floorDiv((at.year - date.year) * MONTHS_PER_YEAR + (at.month - date.month), months);
  place.node = addMonths(date, months * place.steps);
  while (compareBits(place.node, target) === 1) {
    place.steps -= 1;
    place.node = addMonths(date, -months);
  }
  return place;
}

/** Where `target` falls on a grid of `months`-month steps ending at `last`; #NUM! for a target past 2^53 days. */
export function calendarPlace(months: number, last: number, target: number): GridPlace | SpreadsheetError {
  if (wholeCount(Math.floor(target)) === null) return NUM_ERROR;
  const date = ymdOf(last);
  const below = nodeAtOrBefore(date, months, target);
  if (below.node === target) return { position: below.steps, interpolated: false };
  const above = { node: below.node, extra: 0 };
  while (compareBits(above.node, target) === -1) {
    above.node = addMonths(date, months);
    above.extra -= 1;
  }
  if (above.node === target) return { position: below.steps - above.extra, interpolated: false };
  const lower = above.extra === -1 ? below : { steps: below.steps + (-above.extra - 1), node: addMonths(date, -months) };
  return { position: divZero(target - lower.node, above.node - lower.node) + lower.steps, interpolated: true };
}
