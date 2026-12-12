/**
 * How the number-theory functions read and write an exact integer. A number is exact up to 2^53, so one
 * past it is #NUM!; a larger integer is written as digit text ("18446744073709551557"), read exactly up
 * to 2^64. An answer past 2^53 is digit text, so it stays exact. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";

const LARGEST_EXACT_NUMBER = 2 ** 53;
const LARGEST_EXACT_BIGINT = BigInt(LARGEST_EXACT_NUMBER);
// Digit text up to 2^64 − 1 in size, the range sympy's isprime decides by Miller-Rabin alone.
const LARGEST_READ = 2n ** 64n - 1n;
const DIGIT_TEXT = /^-?\d+$/;

/** A number that is a whole number no larger than 2^53 in size; anything else #NUM!. */
const wholeFromNumber = (value: number): bigint | SpreadsheetError =>
  Number.isInteger(value) && Math.abs(value) <= LARGEST_EXACT_NUMBER ? BigInt(value) : NUM_ERROR;

/** Digit text, a minus sign allowed, no larger than 2^64 − 1 in size (#NUM! past it); other text #VALUE!. */
function wholeFromText(text: string): bigint | SpreadsheetError {
  if (text === "") return 0n;
  if (!DIGIT_TEXT.test(text)) return VALUE_ERROR;
  const whole = BigInt(text);
  return whole > LARGEST_READ || whole < -LARGEST_READ ? NUM_ERROR : whole;
}

/** The exact integer a cell value gives: an error is the answer, a blank 0, a logical #VALUE!. */
export function readWhole(value: CellValue): bigint | SpreadsheetError {
  if (isSpreadsheetErrorValue(value)) return value;
  if (typeof value === "number") return wholeFromNumber(value);
  if (typeof value === "string") return wholeFromText(value);
  return typeof value === "boolean" ? VALUE_ERROR : 0n;
}

/** An integer answer: a number up to 2^53 in size, digit text past it. */
export const wholeAnswer = (whole: bigint): number | string =>
  whole <= LARGEST_EXACT_BIGINT && whole >= -LARGEST_EXACT_BIGINT ? Number(whole) : String(whole);
