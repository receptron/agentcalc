/**
 * ROMAN, ARABIC, BASE and DECIMAL, as Microsoft's pages describe them. Pure: values in, text, a
 * number or the error Excel answers out.
 */

import { NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { decimalDigitText } from "./decimalDigits";

const ROMAN_LETTERS: readonly string[] = ["M", "D", "C", "L", "X", "V", "I"];
const ROMAN_VALUES: readonly number[] = [1000, 500, 100, 50, 10, 5, 1];
const LAST_ROMAN_INDEX = ROMAN_VALUES.length - 1;
const HIGHEST_ROMAN = 3999;
const MOST_CONCISE_FORM = 4;
const FIVE = 5;
const FOUR = 4;

interface RomanState {
  text: string;
  rest: number;
}

const letterAt = (index: number): string => ROMAN_LETTERS[index] ?? "";
const valueAt = (index: number): number => ROMAN_VALUES[index] ?? 0;

/** A digit of 4 or 9 at the power `index`: a subtraction, borrowing up to `form` smaller letters
 *  ahead of the larger one (form 0 is CD for 400; the most concise forms reach ID for 499). */
function subtractive(state: RomanState, index: number, digit: number, form: number): RomanState {
  const larger = digit === FOUR ? index - 1 : index - 2;
  const smaller = Array.from({ length: form }).reduce<{ at: number; open: boolean }>(
    (scan) =>
      scan.open && scan.at < LAST_ROMAN_INDEX && valueAt(larger) - valueAt(scan.at + 1) <= state.rest
        ? { at: scan.at + 1, open: true }
        : { ...scan, open: false },
    { at: index, open: true },
  ).at;
  return { text: state.text + letterAt(smaller) + letterAt(larger), rest: state.rest + valueAt(smaller) - valueAt(larger) };
}

/** One power of ten (M, C, X or I at `index`): its digit written in letters. */
function romanPower(state: RomanState, index: number, form: number): RomanState {
  const digit = Math.floor(state.rest / valueAt(index));
  if (digit % FIVE === FOUR) return subtractive(state, index, digit, form);
  const five = digit >= FIVE ? letterAt(index - 1) : "";
  return { text: state.text + five + letterAt(index).repeat(digit % FIVE), rest: state.rest % valueAt(index) };
}

/** ROMAN: `number` (truncated) from 0 to 3999 in form 0 (classic) to 4 (most concise); #VALUE!
 *  outside those. 0 is empty text. */
export function romanText(number: number, form: number): string | SpreadsheetError {
  const [value, kind] = [Math.trunc(number), Math.trunc(form)];
  if (value < 0 || value > HIGHEST_ROMAN || kind < 0 || kind > MOST_CONCISE_FORM) return VALUE_ERROR;
  const powers = [0, 2, 4, 6];
  return powers.reduce<RomanState>((state, index) => romanPower(state, index, kind), { text: "", rest: value }).text;
}

const ROMAN_VALUE: Readonly<Record<string, number>> = { M: 1000, D: 500, C: 100, L: 50, X: 10, V: 5, I: 1 };
const MAX_TEXT_LENGTH = 255;

/** The letters' values summed from the right, each one smaller than the largest after it subtracted:
 *  `IIX` is 10−1−1, as Excel reads it, and the concise forms ROMAN writes read back. */
const romanTotal = (values: readonly number[]): number =>
  values.reduceRight(({ total, largest }, value) => (value < largest ? { total: total - value, largest } : { total: total + value, largest: value }), {
    total: 0,
    largest: 0,
  }).total;

/** ARABIC: a Roman numeral in either case, a leading minus allowed, read by `romanTotal`; empty text
 *  is 0. #VALUE! for text past 255 characters (spaces counted) and anything else, a minus with no
 *  letters after it included. */
export function arabicValue(text: string): number | SpreadsheetError {
  const trimmed = text.trim().toUpperCase();
  const negative = trimmed.startsWith("-");
  const letters = Array.from(negative ? trimmed.slice(1) : trimmed);
  const bareMinus = negative && letters.length === 0;
  if (bareMinus || text.length > MAX_TEXT_LENGTH || !letters.every((letter) => letter in ROMAN_VALUE)) return VALUE_ERROR;
  const values = letters.map((letter) => ROMAN_VALUE[letter] ?? 0);
  const total = romanTotal(values);
  return negative ? -total : total;
}

const LOWEST_RADIX = 2;
const HIGHEST_RADIX = 36;
const HIGHEST_BASE_NUMBER = 2 ** 53;
const LONGEST_MIN_LENGTH = 255;

/** BASE: `number` (truncated, 0 to 2^53) written in `radix` (2 to 36) with capital letters, padded
 *  with zeros to `minLength` (0 to 255). #NUM! outside those. */
export function baseText(number: number, radix: number, minLength: number): string | SpreadsheetError {
  const [value, base, length] = [Math.trunc(number), Math.trunc(radix), Math.trunc(minLength)];
  if (value < 0 || value >= HIGHEST_BASE_NUMBER) return NUM_ERROR;
  if (base < LOWEST_RADIX || base > HIGHEST_RADIX || length < 0 || length > LONGEST_MIN_LENGTH) return NUM_ERROR;
  return value.toString(base).toUpperCase().padStart(length, "0");
}

/** DECIMAL: `text` (letters in either case, read through `decimalDigitText`) read in `radix` (2 to 36).
 *  #NUM! for a digit outside the radix or a radix outside 2 to 36; #VALUE! for text too long. */
export function decimalValue(text: string, radix: number): number | SpreadsheetError {
  const base = Math.trunc(radix);
  if (base < LOWEST_RADIX || base > HIGHEST_RADIX) return NUM_ERROR;
  const digitText = decimalDigitText(text, base);
  if (typeof digitText !== "string") return digitText;
  const digits = Array.from(digitText.toUpperCase()).map((char) => parseInt(char, base));
  if (digits.some((digit) => Number.isNaN(digit))) return NUM_ERROR;
  const value = digits.reduce((sum, digit) => sum * base + digit, 0);
  return Number.isFinite(value) ? value : NUM_ERROR;
}
