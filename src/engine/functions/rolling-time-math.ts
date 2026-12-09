/**
 * The rules of ROLLING over a duration (`"7D"`), as pandas' `rolling("7D", on=…, closed=…)` computes
 * them: each point's window is the points up to it whose date lies within the duration before its own.
 * Dates are serial days, compared in whole milliseconds so hours and minutes are exact.
 */

import { NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { WindowSpan } from "./series-transforms-math";

const MS_PER_SECOND = 1000;
const MS_PER_MICROSECOND = 1 / 1000;
const MS_PER_NANOSECOND = MS_PER_MICROSECOND / 1000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;

/** pandas' fixed offsets a rolling window takes; `"d"` is pandas' older spelling of `"D"`. */
const UNIT_MILLISECONDS = new Map<string, number>([
  ["D", MS_PER_DAY],
  ["d", MS_PER_DAY],
  ["h", MS_PER_HOUR],
  ["min", MS_PER_MINUTE],
  ["s", MS_PER_SECOND],
  ["ms", 1],
  ["us", MS_PER_MICROSECOND],
  ["ns", MS_PER_NANOSECOND],
]);
const DURATION_PART = /(\d+(?:\.\d*)?|\.\d+)?(min|us|ns|ms|D|d|h|s)/giy;
const ANY_CASE_UNITS = new Set(["min", "us", "ns"]);
/** pandas reads `min`, `us` and `ns` in any case (`"90MIN"`), every other unit only as written (`"1H"` and
 *  `"1MS"` raise), so the pattern matches in any case and this drops the case-sensitive misspellings. */
const unitKey = (unit: string): string => (ANY_CASE_UNITS.has(unit.toLowerCase()) ? unit.toLowerCase() : unit);

const NANOSECONDS_PER_MILLISECOND = 1_000_000;
const PANDAS_TIMEDELTA_LIMIT_NS = 2 ** 63;
/** pandas' Timedelta is a signed 64-bit count of nanoseconds, reached as a double as pandas reaches it
 *  (`"9223372036854.775ms"` raises there, `".774ms"` does not); a longer window raises. */
const fitsPandasTimedelta = (milliseconds: number): boolean => milliseconds * NANOSECONDS_PER_MILLISECOND < PANDAS_TIMEDELTA_LIMIT_NS;

/** A duration such as `"7D"`, `"1.5D"`, `"12h"` or `"1D12h"` in milliseconds (possibly a fraction of one),
 *  or null when the text is none or is not longer than zero or longer than pandas reads. */
export function durationMilliseconds(text: string): number | null {
  const parts = [...text.matchAll(DURATION_PART)];
  const matched = parts.reduce((length, [part]) => length + part.length, 0);
  if (text === "" || matched !== text.length) return null;
  const total = parts.reduce((sum, [, count, unit]) => sum + Number(count ?? "1") * (UNIT_MILLISECONDS.get(unitKey(unit ?? "")) ?? Number.NaN), 0);
  return total > 0 && fitsPandasTimedelta(total) ? total : null;
}

export type ClosedSide = "right" | "left" | "both" | "neither";
const CLOSED_SIDES: readonly ClosedSide[] = ["right", "left", "both", "neither"];

/** pandas' `closed`, any letter case, or null when the text names none. */
export const closedSide = (text: string): ClosedSide | null => CLOSED_SIDES.find((side) => side === text.toLowerCase()) ?? null;

/** +1 for dates that never fall, −1 for dates that never rise (and fall somewhere), null for neither. */
function direction(times: readonly number[]): 1 | -1 | null {
  const steps = new Set(times.slice(1).map((time, index) => Math.sign(time - (times[index] ?? time))));
  if (!steps.has(-1)) return 1;
  return steps.has(1) ? null : -1;
}

/** The first index from `from` (not past `to`) where `holds` stops holding. */
function firstFailing(from: number, to: number, holds: (index: number) => boolean): number {
  let index = from;
  while (index < to && holds(index)) index += 1;
  return index;
}

interface WindowRule {
  times: readonly number[];
  sign: 1 | -1;
  windowMs: number;
  closed: ClosedSide;
}

/** Point `point`'s window, searched from the previous point's, since both ends only move forward. */
function spanAt(rule: WindowRule, point: number, previous: WindowSpan): WindowSpan {
  const { times, sign, windowMs, closed } = rule;
  const distance = (index: number): number => sign * ((times[point] ?? 0) - (times[index] ?? 0));
  const outside = closed === "left" || closed === "both" ? (index: number) => distance(index) > windowMs : (index: number) => distance(index) >= windowMs;
  const start = firstFailing(previous.start, point, outside);
  const end = closed === "right" || closed === "both" ? point + 1 : firstFailing(Math.max(previous.end, start), point, (index) => distance(index) > 0);
  return { start, end };
}

/** Each point's window of the duration before it, or null where it holds fewer than `minPeriods`
 *  points. The dates must rise or fall throughout (#VALUE! otherwise, as pandas refuses them), and
 *  min_periods is a whole number from 0. */
export function timeWindows(dates: readonly number[], windowMs: number, closed: ClosedSide, minPeriods: number): (WindowSpan | null)[] | SpreadsheetError {
  if (!Number.isInteger(minPeriods) || minPeriods < 0) return NUM_ERROR;
  const times = dates.map((date) => Math.round(date * MS_PER_DAY));
  const sign = direction(times);
  if (sign === null) return VALUE_ERROR;
  const rule: WindowRule = { times, sign, windowMs, closed };
  const spans = times.reduce<WindowSpan[]>((found, _, point) => {
    found.push(spanAt(rule, point, found.at(-1) ?? { start: 0, end: 0 }));
    return found;
  }, []);
  return spans.map((span) => (span.end - span.start >= minPeriods ? span : null));
}
