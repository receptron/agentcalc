/**
 * The engineering functions' rules, as Microsoft's pages describe them: numbers written in binary,
 * octal and hexadecimal (two's complement in a fixed width), bit operations, DELTA, GESTEP and the
 * error function. Pure: values in, a value or an error out.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

/** A radix the conversions write in, and how many bits its 10 characters hold. */
export interface Radix {
  readonly base: number;
  readonly bits: number;
}

const MOST_CHARACTERS = 10;
export const BINARY: Radix = { base: 2, bits: 10 };
export const OCTAL: Radix = { base: 8, bits: 30 };
export const HEXADECIMAL: Radix = { base: 16, bits: 40 };

const spanOf = (radix: Radix): number => 2 ** radix.bits;
const halfSpanOf = (radix: Radix): number => 2 ** (radix.bits - 1);

/** The value `text` writes in `radix`: up to 10 digits, the top bit the sign. #NUM! for anything else. */
export function readInRadix(text: string, radix: Radix): number | SpreadsheetError {
  if (text.length > MOST_CHARACTERS) return NUM_ERROR;
  const digits = Array.from(text.toUpperCase()).map((char) => parseInt(char, radix.base));
  if (digits.some((digit) => Number.isNaN(digit))) return NUM_ERROR;
  const unsigned = digits.reduce((sum, digit) => sum * radix.base + digit, 0);
  return unsigned >= halfSpanOf(radix) ? unsigned - spanOf(radix) : unsigned;
}

/** Whether `value` fits `radix`'s signed range. */
export const fitsRadix = (value: number, radix: Radix): boolean => value >= -halfSpanOf(radix) && value < halfSpanOf(radix);

/** `value` (a whole number) written in `radix`: a negative one in 10 characters of two's complement,
 *  whatever valid `places` says; otherwise its digits padded to `places`. #NUM! when the value does
 *  not fit, `places` (truncated) is below 1 or above 10, or a positive value needs more. */
export function writeInRadix(value: number, radix: Radix, places: number | null): string | SpreadsheetError {
  const width = places === null ? null : Math.trunc(places);
  if (!fitsRadix(value, radix) || (width !== null && (width < 1 || width > MOST_CHARACTERS))) return NUM_ERROR;
  if (value < 0) return (value + spanOf(radix)).toString(radix.base).toUpperCase();
  const digits = value.toString(radix.base).toUpperCase();
  if (width === null) return digits;
  return digits.length > width ? NUM_ERROR : digits.padStart(width, "0");
}

const LARGEST_BITS_VALUE = 2 ** 48 - 1;
const LONGEST_SHIFT = 53;

/** Whether `value` is a whole number from 0 to 2^48 − 1, as the bit functions take. */
export const isBitsValue = (value: number): boolean => Number.isInteger(value) && value >= 0 && value <= LARGEST_BITS_VALUE;

export type BitOperation = "and" | "or" | "xor";

const BIT_OPERATIONS: Readonly<Record<BitOperation, (left: bigint, right: bigint) => bigint>> = {
  and: (left, right) => left & right,
  or: (left, right) => left | right,
  xor: (left, right) => left ^ right,
};

/** BITAND, BITOR or BITXOR of two values; #NUM! unless both are bit values. */
export function bitwise(operation: BitOperation, left: number, right: number): number | SpreadsheetError {
  if (!isBitsValue(left) || !isBitsValue(right)) return NUM_ERROR;
  return Number(BIT_OPERATIONS[operation](BigInt(left), BigInt(right)));
}

/** `value` shifted left by `shift` bits (right for a negative shift), the shift truncated. #NUM!
 *  unless `value` is a bit value, the shift at most 53 either way, and the answer a bit value. */
export function shiftedLeft(value: number, shift: number): number | SpreadsheetError {
  const bits = Math.trunc(shift);
  if (!isBitsValue(value) || Math.abs(bits) > LONGEST_SHIFT) return NUM_ERROR;
  const shifted = bits >= 0 ? BigInt(value) << BigInt(bits) : BigInt(value) >> BigInt(-bits);
  const answer = Number(shifted);
  return answer <= LARGEST_BITS_VALUE ? answer : NUM_ERROR;
}

// Below this |x| erf is its Taylor series (no underflow of x² near 0); from it on, 1 − erfc.
const SERIES_BELOW = 1.25;
// Below this x erfc is 1 − erf's series; from it on, its continued fraction, which needs fewer terms
// the farther x is from 0 and where 1 − erf would lose digits.
const FRACTION_FROM = 0.75;
const SERIES_TERMS = 40;
// From this |x| on, a difference of two bounds on one side of 0 is taken between erfc's tails.
const TAIL_FROM = 0.5;
const TWO_OVER_ROOT_PI = 2 / Math.sqrt(Math.PI);

function erfSeries(x: number): number {
  const square = x * x;
  const terms = Array.from({ length: SERIES_TERMS }, (_, n) => n);
  const state = { power: x, sum: 0 };
  terms.forEach((n) => {
    state.sum += state.power / (2 * n + 1);
    state.power *= -square / (n + 1);
  });
  return TWO_OVER_ROOT_PI * state.sum;
}

// x split as high + low, the high part with at most this many significant bits, so its square is exact.
const HALF_PRECISION_BITS = 26;

/** e^(−x²) without the rounding of x² itself, which in the far tail costs digits in proportion to x². */
function expMinusSquare(x: number): number {
  const scale = 2 ** (HALF_PRECISION_BITS - Math.ceil(Math.log2(x)));
  const high = Math.trunc(x * scale) / scale;
  const low = x - high;
  return Math.exp(-high * high) * Math.exp(-low * (2 * high + low));
}

// Terms of erfc's continued fraction, evaluated from the last: enough from FRACTION_FROM on that
// more no longer change the answer.
const FRACTION_TERMS = 500;
const ROOT_PI = Math.sqrt(Math.PI);

/** 1 / (e^(x²)·erfc(x)·√π) for x ≥ FRACTION_FROM: x + (1/2)/(x + 1/(x + (3/2)/(x + …))), from the last term. */
const erfcFraction = (x: number): number =>
  Array.from({ length: FRACTION_TERMS }, (_, index) => FRACTION_TERMS - index).reduce((tail, k) => x + k / 2 / tail, x);

/** erfc(x) for x ≥ 0, without underflow before the answer itself does. */
const erfcOfPositive = (x: number): number => (x < FRACTION_FROM ? 1 - erfSeries(x) : expMinusSquare(x) / (ROOT_PI * erfcFraction(x)));

/** erf(x), the error function. */
export function erf(x: number): number {
  if (Math.abs(x) < SERIES_BELOW) return erfSeries(x);
  const value = 1 - erfcOfPositive(Math.abs(x));
  return x < 0 ? -value : value;
}

/** erfc(x) = 1 − erf(x), the complementary error function. */
export function erfc(x: number): number {
  return x >= 0 ? erfcOfPositive(x) : 2 - erfcOfPositive(-x);
}

/** erf(upper) − erf(lower). Bounds on one side of 0, away from it, subtract erfc's tails instead,
 *  so the digits that cancel between two numbers near 1 are never formed. */
export function erfBetween(lower: number, upper: number): number {
  if (lower >= TAIL_FROM && upper >= TAIL_FROM) return erfcOfPositive(lower) - erfcOfPositive(upper);
  if (lower <= -TAIL_FROM && upper <= -TAIL_FROM) return erfcOfPositive(-upper) - erfcOfPositive(-lower);
  return erf(upper) - erf(lower);
}

/** DELTA: 1 when the two numbers are equal, else 0. */
export const delta = (first: number, second: number): number => (first === second ? 1 : 0);

/** GESTEP: 1 when `value` is at least `step`, else 0. */
export const gestep = (value: number, step: number): number => (value >= step ? 1 : 0);
