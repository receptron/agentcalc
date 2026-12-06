/**
 * A number as text, as Excel writes it when a formula turns a number into text (`&`, VALUETOTEXT,
 * the text functions), and the compact form complex numbers are written in. The cell's General
 * display is narrower (generalDisplayText.ts). Pure.
 */

import { SMALLEST_NORMAL } from "./decimalText";

// Excel holds 15 significant digits; the digits JavaScript writes past them are not Excel's.
const SIGNIFICANT_DIGITS = 15;
// Once the decimal exponent reaches 99 in size, Excel keeps one digit fewer: 1.2345678901235E+99.
const SHORT_EXPONENT_DIGITS = 14;
const SHORT_EXPONENT_FROM = 99;
// Decimal form while it has at most 20 characters, the sign not counted: 1E+19 is written out, 1E+20 is not.
const DECIMAL_WIDTH = 20;
// Complex numbers keep 15 digits at any exponent (Excel writes IMEXP("1e3+1i") as 9.71297746009434E+307+…)
// and are written in decimal form from 1E-06 to below 1E+15 only.
const LARGEST_COMPACT_EXPONENT = 14;
const SMALLEST_COMPACT_EXPONENT = -6;
const EXPONENT_DIGITS = 2;
const TRAILING_ZEROS = /0+$/;
const HALF_DIGIT = 5;

interface ScientificParts {
  digits: string;
  exponent: number;
}

/** The 15 significant digits and decimal exponent of a finite, positive `magnitude`. */
function fifteenDigits(magnitude: number): ScientificParts {
  const [mantissa = "0", exponent = "0"] = magnitude.toExponential(SIGNIFICANT_DIGITS - 1).split("e");
  return { digits: mantissa.replace(".", ""), exponent: Number(exponent) };
}

/** 15 digits rounded half up to 14, as Excel rounds its own 15 digits (not the binary value): the
 *  double nearest 1.23456789012345E+99 lies below it, yet Excel writes 1.2345678901235E+99. */
function fourteenDigits({ digits, exponent }: ScientificParts): ScientificParts {
  const kept = String(Number(digits.slice(0, SHORT_EXPONENT_DIGITS)) + (Number(digits[SHORT_EXPONENT_DIGITS]) >= HALF_DIGIT ? 1 : 0));
  return kept.length > SHORT_EXPONENT_DIGITS ? { digits: kept.slice(0, SHORT_EXPONENT_DIGITS), exponent: exponent + 1 } : { digits: kept, exponent };
}

const withoutTrailingZeros = ({ digits, exponent }: ScientificParts): ScientificParts => ({ digits: digits.replace(TRAILING_ZEROS, "") || "0", exponent });

/** `magnitude`'s digits as Excel keeps them, trailing zeros dropped: 15, or 14 once the exponent reaches 99 in size. */
function keptParts(magnitude: number): ScientificParts {
  const parts = fifteenDigits(magnitude);
  return withoutTrailingZeros(Math.abs(parts.exponent) >= SHORT_EXPONENT_FROM ? fourteenDigits(parts) : parts);
}

/** The parts in decimal form: `100000000000000000`, `0.000000007123456`. */
function decimalText({ digits, exponent }: ScientificParts): string {
  if (exponent < 0) return `0.${"0".repeat(-exponent - 1)}${digits}`;
  const whole = digits.slice(0, exponent + 1).padEnd(exponent + 1, "0");
  const fraction = digits.slice(exponent + 1);
  return fraction === "" ? whole : `${whole}.${fraction}`;
}

/** The parts in scientific form: `1E+21`, `1.5E-07`. */
function scientificText({ digits, exponent }: ScientificParts): string {
  const mantissa = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
  const sign = exponent < 0 ? "-" : "+";
  return `${mantissa}E${sign}${String(Math.abs(exponent)).padStart(EXPONENT_DIGITS, "0")}`;
}

/** `number` with its sign, its magnitude written by `magnitudeText`; one too small to be normal as 0.
 *  A value that is not finite is written as JavaScript writes it; the callers never hand one. */
function signedText(number: number, magnitudeText: (magnitude: number) => string): string {
  if (!Number.isFinite(number)) return String(number);
  if (number === 0) return "0";
  // Excel holds no value below the smallest normal number: it writes 0, with the sign it had.
  if (Math.abs(number) < SMALLEST_NORMAL) return number < 0 ? "-0" : "0";
  const text = magnitudeText(Math.abs(number));
  return number < 0 ? `-${text}` : text;
}

function coercedText(magnitude: number): string {
  const parts = keptParts(magnitude);
  const decimal = decimalText(parts);
  return decimal.length <= DECIMAL_WIDTH ? decimal : scientificText(parts);
}

function compactText(magnitude: number): string {
  const parts = withoutTrailingZeros(fifteenDigits(magnitude));
  const scientific = parts.exponent > LARGEST_COMPACT_EXPONENT || parts.exponent < SMALLEST_COMPACT_EXPONENT;
  return scientific ? scientificText(parts) : decimalText(parts);
}

/** `number` written as Excel coerces it to text: 15 significant digits (14 from E±99), in decimal
 *  form while that is at most 20 characters without the sign and in scientific form past that. */
export const generalNumberText = (number: number): string => signedText(number, coercedText);

/** `number` in compact form, as a complex number's parts are written: 15 significant digits, in
 *  decimal form from 1E-06 up to below 1E+15 and in scientific form outside that. */
export const compactNumberText = (number: number): string => signedText(number, compactText);
