/**
 * Numeric coercion helpers for the spreadsheet engine.
 *
 * Two intentionally different reads share one string parser (`parseNumericString`):
 *  - `registry.toNumber` — lenient, for range aggregation (SUM / AVERAGE / …):
 *    anything unreadable becomes 0. PINNED (booleans are 0, not Excel's 1/0).
 *  - `toScalarNumber` — strict, for single-value math functions (ABS / SIGN):
 *    booleans are 1/0 and non-numeric text is `#VALUE!`, matching Excel.
 *
 * `holdsNumber` asks the question neither read can answer once it has coerced:
 * was there a number here at all, or is this 0 the reading of something else.
 */

import type { CellValue } from "./types";
import { VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";
import { dateSerialFromText } from "./dateText";
import { dateTimeValueOf, readingNow, serialOfValueText, type DateReading } from "./timeText";
import { decimalTextValue, fitsValueTextLength } from "./decimalText";
import { halfWidthAscii } from "./widthText";
import { amountTextValue } from "./amountText";
import { mixedFractionValue } from "./mixedFraction";
import { isBlankElement } from "./blankElement";

// A number written plainly (`-1.5`, `.5`, `2e3`), or with thousands separators in threes (`1,200`).
const PLAIN_NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;
const GROUPED_NUMBER = /^[-+]?\d{1,3}(?:,\d{3})+(?:\.\d*)?(?:[eE][-+]?\d+)?$/;
// As a formula reads groups: three digits or more after each comma, a first group not all zeros (`1,2345`, `043,472`; not `0,123`).
const FORMULA_GROUPED_NUMBER = /^[-+]?(?!0+,)\d{1,3}(?:,\d{3,})+(?:\.\d*)?(?:[eE][-+]?\d+)?$/;
// A percentage (`25%`, `1,200 %`) and a currency amount (`$1,000`, `-$5`): the sign may sit outside the `$`.
const PERCENTAGE = /^(.*?)\s*%$/;
const CURRENCY = /^([-+]?)\$(.*)$/;

/** Reads a plain or grouped number, `percents` trailing percents folded in; null when none. */
type WholeNumberReader = (text: string, percents?: number) => number | null;

/** A reader of plain numbers and numbers grouped as `grouped` allows. */
const wholeNumberIn =
  (grouped: RegExp): WholeNumberReader =>
  (text, percents = 0) => {
    if (PLAIN_NUMBER.test(text)) return decimalTextValue(text, percents);
    return grouped.test(text) ? decimalTextValue(text.replace(/,/g, ""), percents) : null;
  };

const wholeNumber = wholeNumberIn(GROUPED_NUMBER);
const formulaWholeNumber = wholeNumberIn(FORMULA_GROUPED_NUMBER);
/** `formulaWholeNumber`, or a mixed fraction (`1 1/2`) when no percent is folded in. */
const formulaAmount: WholeNumberReader = (text, percents = 0) =>
  formulaWholeNumber(text, percents) ?? (percents === 0 ? mixedFractionValue(text, (whole) => formulaWholeNumber(whole)) : null);

/**
 * Parse a spreadsheet string as a number, or `null` when it holds no number.
 *
 * The WHOLE text must be the number — a percentage, a currency amount, a thousands-separated value
 * or a plain one, as Excel reads what is typed into a cell. Text that merely starts with one
 * (`2023-01`, `12abc`, `5% off`) or holds a comma (`Tokyo, Japan`) is text, not its leading digits.
 * The range and digits are `decimalTextValue`'s.
 */
export function parseNumericString(value: string): number | null {
  return fitsValueTextLength(value) ? numericStringValue(value.trim(), wholeNumber) : null;
}

/** `parseNumericString`'s forms of trimmed `text`, the number in them read by `readWhole`. */
function numericStringValue(text: string, readWhole: WholeNumberReader): number | null {
  const [, percentage] = text.match(PERCENTAGE) ?? [];
  if (percentage !== undefined) return readWhole(percentage, 1);
  const [, sign, amount] = text.match(CURRENCY) ?? [];
  if (amount !== undefined) {
    const num = sign !== "" && /^[-+]/.test(amount) ? null : readWhole(amount.trim());
    return num === null ? null : sign === "-" ? -num : num;
  }
  return readWhole(text);
}

// A sign with spaces after it, then an unsigned number (`- 5`); a tab is no such space.
const SPACED_SIGN = /^\s*([-+]) +([^-+\s].*)$/s;

/** A plain or grouped number after a sign and spaces, or null. */
function spacedSignNumber(text: string): number | null {
  const [, sign, rest = ""] = SPACED_SIGN.exec(text) ?? [];
  const number = sign === undefined ? null : formulaWholeNumber(rest.trimEnd());
  return number !== null && sign === "-" ? -number : number;
}

/** A number as a formula reads text, wider than a cell's typing: `parseNumericString`'s forms, a
 *  mixed fraction, a percent before the number, amounts in euros, yen or `US$` (`amountTextValue`),
 *  and spaces between a sign and the number; groups as `FORMULA_GROUPED_NUMBER` reads them. */
export function formulaNumberText(value: string): number | null {
  if (!fitsValueTextLength(value)) return null;
  return numericStringValue(value.trim(), formulaAmount) ?? amountTextValue(value, formulaAmount) ?? spacedSignNumber(value);
}

/**
 * Whether a value holds a number at all, under the same reading `toNumber` uses.
 *
 * `toNumber` answers 0 for text, for a boolean and for a genuine 0 alike, so a
 * caller that must tell "no number here" from "the number zero" — COUNT — cannot
 * ask it. Booleans are not numbers here, matching `toNumber`'s PINNED behaviour.
 */
export function holdsNumber(value: CellValue): boolean {
  if (typeof value === "number") return !isNaN(value);
  if (typeof value !== "string") return false;
  return parseNumericString(value) !== null;
}

/**
 * Strict scalar coercion for single-value math functions (ABS, SIGN). Follows
 * Excel's scalar rules: a boolean is 1 / 0 and genuinely non-numeric text is
 * `#VALUE!` rather than a silent 0 — including text that only starts with a number.
 */
export function toScalarNumber(value: CellValue, preferDDMMYYYY: boolean): number | SpreadsheetError {
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (isBlankElement(value)) return 0;
  if (typeof value !== "string") return value;
  return numberFromText(value, preferDDMMYYYY) ?? VALUE_ERROR;
}

/** Whether dates are read day first, from a context that may leave it unsaid. */
export const dayFirst = (reading: { preferDDMMYYYY?: boolean }): boolean => reading.preferDDMMYYYY === true;

/**
 * The number text stands for where a number is needed, as Excel reads it: a number, spaces around
 * it allowed, or a date, a time or both with no space before them (`--"2020-01-01"` is 43831,
 * `="6 PM"+0` 0.75, `SIGN(" 2024-01-10")` #VALUE!); null for any other text. A date without its
 * year falls in the current one.
 */
export function numberFromText(text: string, preferDDMMYYYY: boolean): number | null {
  return valueOfText(text, readingNow(preferDDMMYYYY));
}

/** `numberFromText` with the reading of dates given: the year a year-less date falls in. Full-width
 *  letters, digits and signs read as their ASCII forms here, as Excel's ja-JP reading takes them,
 *  though a cell typed with them stays text. */
export function valueOfText(text: string, reading: DateReading): number | null {
  return formulaNumberText(halfWidthAscii(text)) ?? (text === text.trimStart() ? serialOfValueText(text, reading) : null);
}

/**
 * Whether a value read from a range or an array counts as a number for SUM, AVERAGE or COUNT: a
 * number only. Text is skipped even when it reads as a number, as in Excel; a number typed into a
 * cell is already a number here, since the cell reader parses it.
 */
export function isRangeNumber(value: CellValue): boolean {
  return typeof value === "number" && !isNaN(value);
}

/** A date function's argument: a date written as text is that date; anything else is read as a
 *  number, with text that is neither a date nor a number #VALUE!. */
function dateArgument(value: CellValue, preferDDMMYYYY = false): number | SpreadsheetError {
  const serial = typeof value === "string" ? dateSerialFromText(value, preferDDMMYYYY) : null;
  return serial ?? toScalarNumber(value, preferDDMMYYYY);
}

/** A date or time function's argument: a date written as text is that date, a date and time or a
 *  time alone is that serial, and anything else reads as a number does (#VALUE! for other text). */
export function dateTimeArgument(value: CellValue, reading: DateReading): number | SpreadsheetError {
  if (typeof value !== "string") return dateArgument(value, reading.preferDDMMYYYY);
  return dateSerialFromText(value, reading.preferDDMMYYYY) ?? dateTimeValueOf(value, reading) ?? dateArgument(value, reading.preferDDMMYYYY);
}
