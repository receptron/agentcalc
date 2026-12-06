/**
 * The calendar arithmetic behind FORECAST.ETS's monthly timelines: serial ↔ (year, month, day), steps of
 * whole months, the walk to the month-step node nearest a time, and where a target falls on a calendar grid.
 * Ported from formulon's `src/eval/ets_calendar.cpp` and the calendar branch of `target_position` in
 * `src/eval/ets_series.cpp` (Apache-2.0, https://github.com/libraz/formulon).
 */

import { NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { compareBits, divZero, toUint32 } from "./etsBits";
import { civilFromDays, daysFromCivil } from "../serialCalendar";

const MAX_DATE_SERIAL = 2958465;
const MAX_WHOLE_COUNT = 2 ** 53;
const MONTHS_PER_YEAR = 12;

/** A date as (year, month, day); a day past the month's end rolls into the next month. */
export interface Ymd {
  year: number;
  month: number;
  day: number;
}

export const floorDiv = (numerator: number, denominator: number): number => Math.floor(numerator / denominator);

/** v truncated toward zero, or null at or past 2^53 in size. */
export const wholeCount = (value: number): number | null => (Math.abs(value) < MAX_WHOLE_COUNT ? Math.trunc(value) : null);

// Serial 0 is 1899-12-30: formulon steps ETS timelines on the real calendar, without Excel's 1900-02-29.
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
