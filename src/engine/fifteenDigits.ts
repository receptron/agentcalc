/**
 * The 15 significant digits Excel keeps of a double: rounded to nearest, except that a double lying
 * exactly halfway keeps the lower digits (Excel writes 100000000000001.5 as 100000000000001, where
 * JavaScript's toPrecision rounds up). Pure.
 */

const SIGNIFICANT_DIGITS = 15;
const MANTISSA_BITS = 52n;
const EXPONENT_MASK = 0x7ffn;
const EXPONENT_BIAS = 1075;
const FLOAT64_BYTES = 8;
const TRAILING_ZEROS = /0+$/;

export interface FifteenDigits {
  /** Exactly 15 digits, the first not 0. */
  digits: string;
  /** The decimal exponent of the first digit. */
  exponent: number;
}

/** The significant digits of `magnitude`'s exact decimal expansion (finite, above 0), trailing zeros dropped. */
function exactSignificantDigits(magnitude: number): string {
  const view = new DataView(new ArrayBuffer(FLOAT64_BYTES));
  view.setFloat64(0, magnitude);
  const bits = view.getBigUint64(0);
  const biased = Number((bits >> MANTISSA_BITS) & EXPONENT_MASK);
  const fraction = bits & ((1n << MANTISSA_BITS) - 1n);
  const mantissa = biased === 0 ? fraction : fraction | (1n << MANTISSA_BITS);
  const binaryExponent = Math.max(biased, 1) - EXPONENT_BIAS;
  const scaled = binaryExponent >= 0 ? mantissa << BigInt(binaryExponent) : mantissa * 5n ** BigInt(-binaryExponent);
  return scaled.toString().replace(TRAILING_ZEROS, "");
}

/** `magnitude` (finite, above 0) in scientific form with `digits` significant digits, split; an exact
 *  tie rounds away from 0. */
export function scientificParts(magnitude: number, digits: number): FifteenDigits {
  const [mantissa = "0", exponent = "0"] = magnitude.toExponential(digits - 1).split("e");
  return { digits: mantissa.replace(".", ""), exponent: Number(exponent) };
}

/** Whether `magnitude` lies exactly halfway between two 15-digit decimals: its exact expansion has
 *  16 significant digits, the last a 5. The 16-digit form is checked first, the exact one only then. */
function isExactTie(magnitude: number): boolean {
  const sixteen = scientificParts(magnitude, SIGNIFICANT_DIGITS + 1);
  if (!sixteen.digits.endsWith("5")) return false;
  const exact = exactSignificantDigits(magnitude);
  return exact.length === SIGNIFICANT_DIGITS + 1 && exact.endsWith("5");
}

/** The 15 digits Excel keeps of `magnitude` (finite, above 0). */
export function fifteenDigitsOf(magnitude: number): FifteenDigits {
  if (!isExactTie(magnitude)) return scientificParts(magnitude, SIGNIFICANT_DIGITS);
  const sixteen = scientificParts(magnitude, SIGNIFICANT_DIGITS + 1);
  return { digits: sixteen.digits.slice(0, SIGNIFICANT_DIGITS), exponent: sixteen.exponent };
}

/** `value` read back at the 15 digits Excel keeps, its sign kept; 0 (either sign) is 0. A value that
 *  is not finite, or whose 15 digits pass the largest double (1.79769313486232E+308), is returned as it is. */
export function atFifteenDigits(value: number): number {
  if (value === 0) return 0;
  if (!Number.isFinite(value)) return value;
  const { digits, exponent } = fifteenDigitsOf(Math.abs(value));
  const sign = value < 0 ? "-" : "";
  const kept = Number(`${sign}${digits[0]}.${digits.slice(1)}e${exponent}`);
  return Number.isFinite(kept) ? kept : value;
}
