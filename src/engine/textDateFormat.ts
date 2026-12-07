/**
 * Excel date and time format codes, read as Excel reads them. Used by the TEXT
 * function and by a cell's display format.
 */

import type { NameList } from "./date-utils";
import { serialMoment, type SerialMoment } from "./serialCalendar";
import { LAST_SERIAL } from "./date-calendar";
import { chooseSection, plainCode, splitFormatSections, splitTextSection } from "./formatSections";
import { textLetterRun } from "./formatCodeLetters";
import { eraName, eraYear, gannenEraYear, japaneseWeekday } from "./japaneseEra";
import { digitByDigit, fieldNumerals } from "./doubleByteNumerals";
import { ENGLISH, writesBuddhistYear, type LocaleNames } from "./localeNames";
import { calendarNamesOf, tagCalendarOf, writesGannen } from "./tagCalendar";
import { tokensUnderCalendar, tokensWithGannen } from "./calendarTokens";
import { sectionNumerals } from "./sectionNumerals";
import type { Numerals } from "./numeralStyles";

type PartKind =
  | "year"
  | "buddhistYear"
  | "taggedBuddhistYear"
  | "tangunYear"
  | "thaiYear"
  | "era"
  | "eraYear"
  | "gannenEraYear"
  | "japaneseWeekday"
  | "month"
  | "day"
  | "hour"
  | "minute"
  | "second";

type ElapsedUnit = "hour" | "minute" | "second";

export type DateToken =
  | { kind: PartKind; width: number }
  | { kind: "elapsed"; unit: ElapsedUnit; width: number }
  | { kind: "meridiem"; am: string; pm: string; /** `AM/PM`, which a locale tag writes in its language. */ isWord: boolean }
  | { kind: "fraction"; digits: number }
  | { kind: "literal"; text: string };

// `a` reaches here only as a run of three or more (formatCodeLetters.ts reads `a` and `aa` as text).
const PART_LETTERS: Record<string, PartKind> = {
  y: "year",
  b: "buddhistYear",
  g: "era",
  e: "eraYear",
  a: "japaneseWeekday",
  m: "month",
  d: "day",
  h: "hour",
  s: "second",
};
// `r` is `ee`; `rr` and longer the full era name, then `ee`.
const ERA_YEAR_PADDED = 2;
const ERA_FULL_NAME = 3;
// ja-JP's General: the date reader leaves it to the number path, as `General` is.
const JAPANESE_GENERAL = /^g\/標準/i;
// The meridiem codes and what each writes before and after noon; `AM/PM` and `A/P` keep the case of their `A`.
const AM_PM = "am/pm";
const MERIDIEMS: Record<string, readonly [string, string]> = { [AM_PM]: ["AM", "PM"], "a/p": ["A", "P"], "上午/下午": ["上午", "下午"] };
const BUDDHIST_ERA_OFFSET = 543;
const TANGUN_ERA_OFFSET = 2333;
const HOURS_PER_HALF_DAY = 12;
const SHORT_YEAR_DIVISOR = 100;
const FULL_NAME_WIDTH = 4;
const INITIAL_WIDTH = 5;
// Excel shows a fraction of a second to at most the millisecond (`ss.000`).
const MAX_FRACTION_DIGITS = 3;

interface Scan {
  tokens: DateToken[];
  index: number;
  declined: boolean;
}

// `[h]`, `[mm]`, `[ss]`: the whole time in that unit. Any other bracket left once the literals are
// quoted (a condition such as `[>=100]`) is a code this does not read.
const ELAPSED = /^\[(h+|m+|s+)\]/i;
const ELAPSED_UNITS: Record<string, ElapsedUnit> = { h: "hour", m: "minute", s: "second" };
// An unquoted `0` or `#` makes it a number code (`0.00 d`, `$#,##0 USD`), whose
// letters are text; that also declines fractional seconds (`ss.0`). A Latin letter
// some locale reads as a code that this does not read (the refused `n`, the exponent's `E`
// after a number) declines it too; any other letter is text (formatCodeLetters.ts).
const DECLINED_CHARACTER = /^[0#A-Za-z]$/;

const runLength = (pattern: string, start: number, letter: string): number => {
  const rest = Array.from(pattern.slice(start).toLowerCase());
  const end = rest.findIndex((char) => char !== letter);
  return end === -1 ? rest.length : end;
};

const meridiemToken = (code: string, lowercase: boolean): DateToken => {
  const [am, pm] = (MERIDIEMS[code] ?? ["AM", "PM"]).map((text) => (lowercase ? text.toLowerCase() : text));
  return { kind: "meridiem", am: am ?? "", pm: pm ?? "", isWord: code === AM_PM };
};

/** A meridiem (`AM/PM`, `a/p`, `上午/下午`) at `scan.index`: the next index, or null. */
const readMeridiem = (pattern: string, scan: Scan): number | null => {
  const meridiem = Object.keys(MERIDIEMS).find((code) => pattern.slice(scan.index, scan.index + code.length).toLowerCase() === code);
  if (meridiem === undefined) return null;
  scan.tokens.push(meridiemToken(meridiem, pattern[scan.index] === "a"));
  return scan.index + meridiem.length;
};

/** Letters that are no code (formatCodeLetters.ts), as text: the next index, or null. */
const readTextLetters = (pattern: string, scan: Scan): number | null => {
  const run = textLetterRun(pattern, scan.index);
  if (run === 0) return null;
  scan.tokens.push({ kind: "literal", text: pattern.slice(scan.index, scan.index + run) });
  return scan.index + run;
};

/** A date or time part (`yyyy`, `mm`, `bb`): the next index, or null. */
const readPart = (pattern: string, scan: Scan): number | null => {
  const letter = (pattern[scan.index] ?? "").toLowerCase();
  const part = PART_LETTERS[letter];
  if (part === undefined) return null;
  const width = runLength(pattern, scan.index, letter);
  scan.tokens.push({ kind: part, width });
  return scan.index + width;
};

/** `r` (`ee`) or `rr` and longer (the full era name, then `ee`): the next index, or null. */
const readEraYearCode = (pattern: string, scan: Scan): number | null => {
  if ((pattern[scan.index] ?? "").toLowerCase() !== "r") return null;
  const width = runLength(pattern, scan.index, "r");
  if (width > 1) scan.tokens.push({ kind: "era", width: ERA_FULL_NAME });
  scan.tokens.push({ kind: "eraYear", width: ERA_YEAR_PADDED });
  return scan.index + width;
};

/** `G/標準` is ja-JP's General, no era code: decline the date reading. The next index, or null. */
const declineGeneral = (pattern: string, scan: Scan): number | null => {
  if (!JAPANESE_GENERAL.test(pattern.slice(scan.index))) return null;
  scan.declined = true;
  return pattern.length;
};

/** Read the token starting at `scan.index` and move past it. */
const readToken = (pattern: string, scan: Scan): void => {
  if (readFraction(pattern, scan)) return;
  if (pattern[scan.index] === "[") scan.index = readElapsed(pattern, scan);
  else scan.index = readMeridiem(pattern, scan) ?? readTextLetters(pattern, scan) ?? readWord(pattern, scan);
};

/** A General word, an era-year code, a date or time part, or a literal: the next index. */
const readWord = (pattern: string, scan: Scan): number =>
  declineGeneral(pattern, scan) ?? readEraYearCode(pattern, scan) ?? readPart(pattern, scan) ?? readLiteral(pattern, scan);

/** An elapsed unit (`[h]`, `[mm]`, `[ss]`), or a decline for any other bracket. Returns the next index. */
const readElapsed = (pattern: string, scan: Scan): number => {
  const run = ELAPSED.exec(pattern.slice(scan.index))?.[1];
  const unit = run === undefined ? undefined : ELAPSED_UNITS[run.charAt(0).toLowerCase()];
  if (run === undefined || unit === undefined) {
    scan.declined = true;
    return scan.index + 1;
  }
  scan.tokens.push({ kind: "elapsed", unit, width: run.length });
  return scan.index + run.length + 2;
};

/** A fraction of a second (`ss.00`): a `.` right after a second part, then its `0`s. Moves past it
 *  and answers true, or answers false and leaves the `.` to be read as text. */
const readFraction = (pattern: string, scan: Scan): boolean => {
  if (pattern[scan.index] !== "." || !isUnit(scan.tokens.at(-1), "second")) return false;
  const digits = runLength(pattern, scan.index + 1, "0");
  if (digits === 0) return false;
  if (digits > MAX_FRACTION_DIGITS) scan.declined = true;
  scan.tokens.push({ kind: "fraction", digits });
  scan.index += digits + 1;
  return true;
};

const isUnit = (token: DateToken | undefined, unit: "hour" | "second"): boolean => token?.kind === unit || (token?.kind === "elapsed" && token.unit === unit);

/** A `"quoted"` run, a `\`-escaped character, or one plain character. Returns the next index. */
const readLiteral = (pattern: string, scan: Scan): number => {
  const char = pattern[scan.index] ?? "";
  if (char === '"') {
    const close = pattern.indexOf('"', scan.index + 1);
    const end = close === -1 ? pattern.length : close;
    scan.tokens.push({ kind: "literal", text: pattern.slice(scan.index + 1, end) });
    return end + 1;
  }
  if (char === "\\") {
    scan.tokens.push({ kind: "literal", text: pattern[scan.index + 1] ?? "" });
    return scan.index + 2;
  }
  if (DECLINED_CHARACTER.test(char)) scan.declined = true;
  scan.tokens.push({ kind: "literal", text: char });
  return scan.index + 1;
};

/** The nearest date or time part from `start` stepping by `step`, past any text. */
const neighbour = (tokens: DateToken[], start: number, step: number): DateToken | undefined => {
  const rest = step < 0 ? tokens.slice(0, start + 1).toReversed() : tokens.slice(start);
  return rest.find((token) => token.kind !== "literal");
};

// Excel reads `m` / `mm` as minutes when the part before it is an hour or the
// part after it a second, whatever text stands between: its own Japanese time
// format `h"時"mm"分"` shows minutes. Anywhere else it is the month.
const resolveMinutes = (tokens: DateToken[]): DateToken[] =>
  tokens.map((token, index) => {
    if (token.kind !== "month" || token.width > 2) return token;
    const isMinute = isUnit(neighbour(tokens, index - 1, -1), "hour") || isUnit(neighbour(tokens, index + 1, 1), "second");
    return isMinute ? { kind: "minute", width: token.width } : token;
  });

/**
 * Split an Excel date/time format code into tokens, reading its letters
 * case-insensitively. `null` when the code holds no date or time part, or uses
 * a feature this module does not render.
 */
export const parseDatePattern = (pattern: string): DateToken[] | null => {
  const scan: Scan = { tokens: [], index: 0, declined: false };
  while (scan.index < pattern.length) readToken(pattern, scan);
  if (scan.declined) return null;
  const tokens = resolveMinutes(scan.tokens);
  return tokens.some((token) => token.kind !== "literal") ? tokens : null;
};

/** `b` under a locale tag that is not Thai: the Gregorian year, still read as a `b` (localeNames.ts). */
const asTaggedBuddhistYear = (token: DateToken): DateToken => (token.kind === "buddhistYear" ? { kind: "taggedBuddhistYear", width: token.width } : token);

export interface DateSection {
  tokens: DateToken[];
  /** The serial the section shows: a negative section shows the number without its sign. */
  serial: number;
  /** The numerals the section writes its fields in (sectionNumerals.ts), or null. */
  numerals: Numerals | null;
  /** The names the first section's locale tag and its calendar choose, or null for English. */
  names: LocaleNames | null;
}

/** The date code of the section `serial` falls in (a text section aside, so `yyyy-mm-dd;@` is
 *  a date code), its colours, `_x` and `[$sym-locale]` read as the text they write. */
export const parseDateFormat = (format: string, serial: number): DateSection | null => {
  const sections = splitFormatSections(format);
  const section = chooseSection(serial, splitTextSection(sections).numberSections);
  const tokens = section ? parseDatePattern(plainCode(section.code)) : null;
  if (!section || !tokens) return null;
  const firstSection = sections[0] ?? "";
  const numerals = sectionNumerals(firstSection, section.code)?.numerals ?? null;
  return { tokens: tokensUnderTag(tokens, firstSection, numerals), serial: section.value, numerals, names: calendarNamesOf(firstSection) };
};

/** A section's tokens as the first section's locale tag writes them: `b`, the calendar's years, the gannen year. */
function tokensUnderTag(tokens: DateToken[], firstSection: string, numerals: Numerals | null): DateToken[] {
  const withBuddhistYear = writesBuddhistYear(firstSection) ? tokens : tokens.map(asTaggedBuddhistYear);
  const underCalendar = tokensUnderCalendar(withBuddhistYear, tagCalendarOf(firstSection).years);
  // A `[DBNum]` writes the first year as a numeral (`[DBNum1]ggge` is `令和一`).
  return numerals === null && writesGannen(firstSection) ? tokensWithGannen(underCalendar) : underCalendar;
}

const padded = (value: number, width: number): string => value.toString().padStart(Math.min(width, 2), "0");

const named = (names: NameList, index: number, width: number): string => {
  const name = names[index] ?? names[0];
  return width >= INITIAL_WIDTH ? name.charAt(0) : name;
};

const renderYear = (year: number, width: number): string => (width > 2 ? year.toString() : padded(year % SHORT_YEAR_DIVISOR, 2));

const renderMonth = (month: number, width: number, names: LocaleNames): string => {
  if (width < 3) return padded(month + 1, width);
  return named(width >= FULL_NAME_WIDTH ? names.monthsFull : names.monthsShort, month, width);
};

const renderDay = (date: SerialMoment, width: number, names: LocaleNames): string => {
  if (width < 3) return padded(date.day, width);
  return (width >= FULL_NAME_WIDTH ? names.daysFull : names.daysShort)[date.weekday] ?? names.daysFull[0];
};

const clockHour = (hours: number, twelveHour: boolean): number => (twelveHour ? hours % HOURS_PER_HALF_DAY || HOURS_PER_HALF_DAY : hours);

type PartRenderer = (date: SerialMoment, width: number, twelveHour: boolean, names: LocaleNames) => string;

const PART_RENDERERS: Record<PartKind, PartRenderer> = {
  year: (date, width) => renderYear(date.year, width),
  buddhistYear: (date, width) => renderYear(date.year + BUDDHIST_ERA_OFFSET, width),
  taggedBuddhistYear: (date, width) => renderYear(date.year, width),
  tangunYear: (date, width) => renderYear(date.year + TANGUN_ERA_OFFSET, width),
  thaiYear: (date, width) => renderYear(date.year + BUDDHIST_ERA_OFFSET, width),
  era: eraName,
  eraYear,
  gannenEraYear,
  japaneseWeekday: (date, width) => japaneseWeekday(date.weekday, width),
  month: (date, width, _twelveHour, names) => renderMonth(date.month - 1, width, names),
  day: (date, width, _twelveHour, names) => renderDay(date, width, names),
  hour: (date, width, twelveHour) => padded(clockHour(date.hour, twelveHour), width),
  minute: (date, width) => padded(date.minute, width),
  second: (date, width) => padded(date.second, width),
};

const SECONDS_PER_DAY = 24 * 60 * 60;
const SECONDS_PER_UNIT: Record<ElapsedUnit, number> = { hour: 60 * 60, minute: 60, second: 1 };

/** The serial rounded once to the precision a code shows, every part read from that one rounding. */
interface ShownTime {
  date: SerialMoment;
  /** The whole serial in whole seconds, for the elapsed units. */
  elapsedSeconds: number;
  /** The fraction of a second, as the code's digits write it. */
  fraction: string;
}

/** How many digits of a second the code shows: 0 without a fraction of a second. */
const fractionDigits = (tokens: readonly DateToken[]): number => tokens.reduce((digits, token) => (token.kind === "fraction" ? token.digits : digits), 0);

/** `serial`'s time of day rounded to `digits` decimals of a second, as `serialMoment` rounds to the
 *  second. The elapsed units count the whole days and that same rounded time, so an elapsed hour
 *  never disagrees with the minutes and seconds beside it. */
const shownTime = (serial: number, digits: number): ShownTime => {
  const scale = 10 ** digits;
  const days = Math.floor(serial);
  const timeUnits = Math.round((serial - days) * SECONDS_PER_DAY * scale);
  const timeSeconds = Math.floor(timeUnits / scale);
  return {
    date: serialMoment(days + timeSeconds / SECONDS_PER_DAY),
    elapsedSeconds: days * SECONDS_PER_DAY + timeSeconds,
    fraction: String(timeUnits % scale).padStart(digits, "0"),
  };
};

const renderElapsed = (seconds: number, unit: ElapsedUnit, width: number): string => String(Math.floor(seconds / SECONDS_PER_UNIT[unit])).padStart(width, "0");

const NAME_WIDTH = 3;
const BUDDHIST_KINDS: ReadonlySet<string> = new Set(["buddhistYear", "taggedBuddhistYear"]);
const YEAR_KINDS: ReadonlySet<string> = new Set(["year", "tangunYear", "thaiYear", ...BUDDHIST_KINDS]);

/** A full year (`yyyy`, `bbbb`) and a fraction of a second write their digits; `b`/`bb` write
 *  theirs twice, as Excel ja-JP records. */
function digitsOnlyField(token: DateToken, written: string, numerals: Numerals): string | null {
  if (token.kind === "fraction" || (YEAR_KINDS.has(token.kind) && "width" in token && token.width >= NAME_WIDTH)) return digitByDigit(written, numerals);
  return BUDDHIST_KINDS.has(token.kind) ? digitByDigit(`${written}${written}`, numerals) : null;
}

const CLOCK_FIELDS: ReadonlySet<string> = new Set([
  "year",
  "taggedBuddhistYear",
  "tangunYear",
  "thaiYear",
  "month",
  "day",
  "hour",
  "minute",
  "second",
  "eraYear",
]);

/** Whether a token writes a number: a clock field (a month or day by its number), a year, an elapsed unit, a fraction. */
const isNumberField = (token: DateToken): boolean => {
  if (token.kind === "elapsed" || token.kind === "fraction" || token.kind === "buddhistYear") return true;
  return CLOCK_FIELDS.has(token.kind) && !((token.kind === "month" || token.kind === "day") && token.width >= NAME_WIDTH);
};

/** The numerals with the 1 before 十 left out or kept as a clock field writes it. */
const clockNumerals = (numerals: Numerals): Numerals =>
  numerals.placeUnits === null
    ? numerals
    : { ...numerals, placeUnits: { ...numerals.placeUnits, writesOneBeforeSmallUnit: numerals.placeUnits.writesOneInClockField } };

/** A numeric field in numerals with place units: place units, or digits where Excel writes them. */
function withPlaceUnitField(token: DateToken, written: string, numerals: Numerals): string {
  const digitsOnly = digitsOnlyField(token, written, numerals);
  if (digitsOnly !== null) return digitsOnly;
  if (token.kind === "elapsed") return fieldNumerals(written, numerals);
  // `[DBNum3]` writes a date or clock field in full-width digits, without place units.
  return numerals.writesClockFieldDigits ? digitByDigit(written, numerals) : fieldNumerals(written, clockNumerals(numerals));
}

/** A field in the section's numerals: names and text as written; numbers digit by digit in numerals
 *  without place units (`[DBNum4]` in ja-JP, Thai digits), else as `withPlaceUnitField` writes them. */
function inNumerals(token: DateToken, written: string, numerals: Numerals): string {
  if (!isNumberField(token)) return written;
  return numerals.placeUnits === null ? digitByDigit(written, numerals) : withPlaceUnitField(token, written, numerals);
}

type MeridiemToken = Extract<DateToken, { kind: "meridiem" }>;

/** The markers a meridiem writes: `AM/PM` in the locale's language when a tag names one, in the
 *  case its `a` is written in; other codes as written. */
const meridiemMarkers = (token: MeridiemToken, names: LocaleNames | null): readonly [string, string] => {
  if (!token.isWord || names === null) return [token.am, token.pm];
  const isLowercase = token.am !== token.am.toUpperCase();
  return isLowercase ? [names.meridiem[0].toLowerCase(), names.meridiem[1].toLowerCase()] : names.meridiem;
};

const renderMeridiem = (token: MeridiemToken, hour: number, names: LocaleNames | null): string => {
  const [am, pm] = meridiemMarkers(token, names);
  return hour >= HOURS_PER_HALF_DAY ? pm : am;
};

const renderToken = (token: DateToken, shown: ShownTime, twelveHour: boolean, names: LocaleNames | null): string => {
  if (token.kind === "literal") return token.text;
  if (token.kind === "fraction") return `.${shown.fraction}`;
  if (token.kind === "meridiem") return renderMeridiem(token, shown.date.hour, names);
  if (token.kind === "elapsed") return renderElapsed(shown.elapsedSeconds, token.unit, token.width);
  return PART_RENDERERS[token.kind](shown.date, token.width, twelveHour, names ?? ENGLISH);
};

/** Whether `serial` falls on a date Excel has, once its time is rounded to the precision `tokens`
 *  show (the second without a fraction): 9999-12-31 23:59:59.9 is the next day under `ss`. */
export const isRenderableSerial = (serial: number, tokens: readonly DateToken[] = []): boolean => {
  const scale = 10 ** fractionDigits(tokens);
  const days = Math.floor(serial);
  const roundedSeconds = Math.round((serial - days) * SECONDS_PER_DAY * scale) / scale;
  return days >= 0 && days + roundedSeconds / SECONDS_PER_DAY < LAST_SERIAL + 1;
};

/** Render a date serial with the tokens `parseDatePattern` read, its numbers in a `[DBNum]`'s numerals
 *  and its names in a locale tag's language when given. */
export const renderDatePattern = (serial: number, tokens: DateToken[], numerals: Numerals | null = null, names: LocaleNames | null = null): string => {
  const shown = shownTime(serial, fractionDigits(tokens));
  const twelveHour = tokens.some((token) => token.kind === "meridiem");
  const written = tokens.map((token) => renderToken(token, shown, twelveHour, names));
  return (numerals === null ? written : written.map((text, index) => inNumerals(tokens[index] ?? { kind: "literal", text }, text, numerals))).join("");
};
