/**
 * The minus a number format puts before a negative number it writes in the section that shows the sign
 * (the first, when the code has no negative section). Pure.
 *
 * Where the written digits are not all zero, or a subnormal one writes its digitless exponent or fraction form
 * (subnormalText.ts), the minus is written. Where they are zeros only (-0.4 under `0`, -1E-17 under `0.00%`), TEXT
 * drops it, as Excel's saved TEXT answers show (`TEXT(-1/3,"0")` is `0`), while the cell display keeps it (`-0`).
 * A number written with no zero digit either (an empty `#`, an overflowed scaling) keeps main's minus in both.
 */

const NONZERO_DIGIT = /[1-9]/;
const ZERO_DIGIT = /0/;

/** Whether a negative written as zeros only keeps its minus: the cell display does, TEXT does not. */
export type RoundedZeroSign = "kept" | "dropped";

export interface SignedNumber {
  /** Whether the value is below zero and its section shows the sign. */
  showsMinus: boolean;
  /** The number as the section writes it, its literals masked out. */
  writtenDigits: string;
  /** Whether a subnormal value is written in a form that signs its zero digits (`-0.00E-01`, `-0    `). */
  signsZeroDigits: boolean;
  /** Whether the value is subnormal, so it has no digits to write. */
  hasNoDigits: boolean;
}

/** The minus written before the number, or "" (see the file comment). */
export function numberMinus(number: SignedNumber, roundedZero: RoundedZeroSign): "-" | "" {
  if (!number.showsMinus) return "";
  if (NONZERO_DIGIT.test(number.writtenDigits) || number.signsZeroDigits) return "-";
  if (number.hasNoDigits) return "";
  return roundedZero === "kept" || !ZERO_DIGIT.test(number.writtenDigits) ? "-" : "";
}
