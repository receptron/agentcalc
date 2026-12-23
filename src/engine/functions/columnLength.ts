/**
 * A column's Euclidean length held as mantissa·2^exponent, worked on the column scaled on its own, so a column near
 * the subnormals keeps its digits until the length is brought to its final scale.
 */

import { timesPowerOfTwo } from "./scaledNumber";
import { scaleExponent } from "./equilibration";
import { euclidean } from "./linear-algebra-math";

const SMALLEST_NORMAL = 2 ** -1022;

export interface ColumnLength {
  mantissa: number;
  exponent: number;
}

/** A length in the normal range is the plain euclidean, so ordinary columns are measured as before. */
export function columnLength(column: readonly number[]): ColumnLength {
  const plain = euclidean(column);
  if (plain >= SMALLEST_NORMAL || plain === 0) return { mantissa: plain, exponent: 0 };
  const exponent = scaleExponent(column);
  return { mantissa: euclidean(column.map((value) => timesPowerOfTwo(value, -exponent))), exponent };
}

/** The length times 2^shift, the two exponents combined before it is rounded once. */
export const lengthTimesPowerOfTwo = ({ mantissa, exponent }: ColumnLength, shift: number): number => timesPowerOfTwo(mantissa, exponent + shift);

/** Longer first; a 0 length sorts last. */
export function longerFirst(left: ColumnLength, right: ColumnLength): number {
  if (left.mantissa === 0 || right.mantissa === 0) return right.mantissa - left.mantissa;
  return timesPowerOfTwo(right.mantissa, right.exponent - left.exponent) - left.mantissa;
}
