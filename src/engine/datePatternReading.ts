/**
 * Text read back through a date format code (DATEPARSE): the code is read as TEXT reads it
 * (textDateFormat.ts), and each part is matched with the pattern CPython's `_strptime` compiles for
 * its directive, so `dd.mm.yyyy` reads as `%d.%m.%Y` does. Pure: the current year is passed in.
 */

import type { DateToken } from "./dateToken";
import { parseDatePattern } from "./textDateFormat";
import { DAY_NAMES_FULL, DAY_NAMES_SHORT, MONTH_NAMES_FULL, MONTH_NAMES_SHORT, type NameList } from "./date-utils";
import { serialOfWrittenDay, writtenYear } from "./writtenDateParts";

type Field = "year" | "month" | "monthName" | "day" | "weekday" | "hour" | "minute" | "second" | "fraction" | "meridiem";

interface Piece {
  source: string;
  field: Field | null;
}

/** A compiled code: the anchored pattern, the field each group reads, and how the parts read. */
interface Reader {
  pattern: RegExp;
  fields: Field[];
  readsShortYear: boolean;
  readsDate: boolean;
  meridiem: { pm: string } | null;
}

// CPython's `_strptime.TimeRE` patterns, alternatives in its order, so a run of digits splits alike; `\d` is ASCII only here.
const DAY = "3[01]|[12]\\d|0[1-9]|[1-9]| [1-9]";
const HOUR_OF_DAY = "2[0-3]|[01]\\d|\\d| \\d";
const HOUR_OF_HALF_DAY = "1[0-2]|0[1-9]|[1-9]| [1-9]";
const MONTH = "1[0-2]|0[1-9]|[1-9]";
const MINUTE = "[0-5]\\d|\\d";
const SECOND = "6[01]|[0-5]\\d|\\d";
const FULL_YEAR = "\\d\\d\\d\\d";
const SHORT_YEAR = "\\d\\d";
const FRACTION = "[0-9]{1,6}";
const SHORT_YEAR_WIDTH = 2;
const SHORT_NAME_WIDTH = 3;
const FULL_NAME_WIDTH = 4;
const LAST_NAMED_WIDTH = 4;
const LAST_SECOND = 59;
const HOURS_PER_HALF_DAY = 12;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_DAY = 86_400;
// A weekday name is read and not checked, as strptime reads it, so it is no date part.
const DATE_FIELDS: ReadonlySet<Field> = new Set(["year", "month", "monthName", "day"]);

const escaped = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&");

// The pattern is anchored at both ends, so a shorter name tried first is backtracked out of.
const namesSource = (names: NameList): string => names.map(escaped).join("|");

const group = (source: string, field: Field): Piece => ({ source: `(${source})`, field });

/** A month or a day part: its number, or its name (three letters short, four and more in full). */
function namedPiece(token: { kind: "month" | "day"; width: number }): Piece | null {
  const isMonth = token.kind === "month";
  if (token.width < SHORT_NAME_WIDTH) return group(isMonth ? MONTH : DAY, isMonth ? "month" : "day");
  if (isMonth && token.width > LAST_NAMED_WIDTH) return null;
  const full = token.width >= FULL_NAME_WIDTH;
  const names = isMonth ? (full ? MONTH_NAMES_FULL : MONTH_NAMES_SHORT) : full ? DAY_NAMES_FULL : DAY_NAMES_SHORT;
  return group(namesSource(names), isMonth ? "monthName" : "weekday");
}

/** The piece a date or time token reads, or null for one DATEPARSE does not read (era, elapsed). */
function pieceOf(token: DateToken, twelveHour: boolean): Piece | null {
  if (token.kind === "literal") return { source: token.text, field: null };
  if (token.kind === "fraction") return { source: `\\.(${FRACTION})`, field: "fraction" };
  if (token.kind === "meridiem") return group(`${escaped(token.am)}|${escaped(token.pm)}`, "meridiem");
  if (token.kind === "month" || token.kind === "day") return namedPiece({ kind: token.kind, width: token.width });
  if (token.kind === "year") return group(token.width > SHORT_YEAR_WIDTH ? FULL_YEAR : SHORT_YEAR, "year");
  if (token.kind === "hour") return group(twelveHour ? HOUR_OF_HALF_DAY : HOUR_OF_DAY, "hour");
  if (token.kind === "minute") return group(MINUTE, "minute");
  return token.kind === "second" ? group(SECOND, "second") : null;
}

/** Literal text as `_strptime` matches it: escaped, any run of white space matching one or more. */
const literalSource = (text: string): string => escaped(text).replace(/\s+/g, "\\s+");

/** The pieces' pattern, adjacent literals joined first so a run of spaces is one `\s+`. */
function patternSource(pieces: readonly Piece[]): string {
  const parts: string[] = [];
  const pending: string[] = [];
  pieces.forEach((piece) => {
    if (piece.field === null) {
      pending.push(piece.source);
      return;
    }
    parts.push(literalSource(pending.splice(0).join("")), piece.source);
  });
  parts.push(literalSource(pending.join("")));
  return parts.join("");
}

/** The part a field reads: a month by number or by name is the one month part. */
const partOf = (field: Field): Field => (field === "monthName" ? "month" : field);

/** The reader a date format code compiles to, or null for a code DATEPARSE cannot read. */
export function compileDatePattern(code: string): Reader | null {
  const tokens = parseDatePattern(code);
  if (tokens === null) return null;
  const meridiemToken = tokens.find((token) => token.kind === "meridiem");
  const pieces = tokens.map((token) => pieceOf(token, meridiemToken !== undefined));
  if (pieces.some((piece) => piece === null)) return null;
  const read = pieces.filter((piece): piece is Piece => piece !== null);
  const fields = read.flatMap((piece) => (piece.field === null ? [] : [piece.field]));
  if (new Set(fields.map(partOf)).size !== fields.length) return null;
  return {
    pattern: new RegExp(`^${patternSource(read)}$`, "i"),
    fields,
    readsShortYear: tokens.some((token) => token.kind === "year" && token.width <= SHORT_YEAR_WIDTH),
    readsDate: fields.some((field) => DATE_FIELDS.has(field)),
    meridiem: meridiemToken?.kind === "meridiem" ? { pm: meridiemToken.pm } : null,
  };
}

/** What each field read, by name. */
type Readings = Partial<Record<Field, string>>;

function readingsOf(reader: Reader, text: string): Readings | null {
  const match = reader.pattern.exec(text);
  if (match === null) return null;
  return Object.fromEntries(reader.fields.map((field, index) => [field, match[index + 1] ?? ""]));
}

const nameNumber = (names: NameList, written: string): number => names.findIndex((name) => name.toLowerCase() === written.toLowerCase()) + 1;

/** The month read by number or by name, short or in full. */
function monthOf(readings: Readings): number {
  if (readings.month !== undefined) return Number(readings.month);
  const name = readings.monthName;
  if (name === undefined) return 1;
  return Math.max(nameNumber(MONTH_NAMES_SHORT, name), nameNumber(MONTH_NAMES_FULL, name));
}

/** The day's serial: a part left out is the current year, January or the first. */
function daySerial(reader: Reader, readings: Readings, currentYear: number): number | null {
  if (!reader.readsDate) return 0;
  const writtenYearText = readings.year ?? "";
  const year = reader.readsShortYear ? writtenYear(writtenYearText, currentYear) : writtenYearText === "" ? currentYear : Number(writtenYearText);
  return serialOfWrittenDay(year, monthOf(readings), readings.day === undefined ? 1 : Number(readings.day));
}

/** The hour on the 24-hour clock: with a meridiem, 12 AM is 0 and 1 PM is 13. */
function hourOf(reader: Reader, readings: Readings): number {
  if (readings.hour === undefined) return 0;
  const hour = Number(readings.hour);
  // As strptime's %p, a meridiem only moves an hour read beside it.
  if (reader.meridiem === null) return hour;
  const isPm = (readings.meridiem ?? "").toLowerCase() === reader.meridiem.pm.toLowerCase();
  return (hour % HOURS_PER_HALF_DAY) + (isPm ? HOURS_PER_HALF_DAY : 0);
}

/** The time of day as a fraction of a day, or null for a second past 59. */
function dayFraction(reader: Reader, readings: Readings): number | null {
  const second = Number(readings.second ?? 0);
  if (second > LAST_SECOND) return null;
  const fraction = readings.fraction === undefined ? 0 : Number(`0.${readings.fraction}`);
  const seconds = hourOf(reader, readings) * SECONDS_PER_HOUR + Number(readings.minute ?? 0) * SECONDS_PER_MINUTE + second + fraction;
  return seconds / SECONDS_PER_DAY;
}

/** `text` read through `reader` as a serial, or null when it does not match or names no such moment. */
export function readWithPattern(reader: Reader, text: string, currentYear: number): number | null {
  const readings = readingsOf(reader, text);
  if (readings === null) return null;
  const day = daySerial(reader, readings, currentYear);
  const time = dayFraction(reader, readings);
  return day === null || time === null ? null : day + time;
}
