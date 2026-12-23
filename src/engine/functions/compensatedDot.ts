/**
 * Σ uₖ·vₖ as if worked in twice a double's precision, then rounded (Ogita, Rump and Oishi's Dot2): each
 * product's and each addition's rounding error is carried beside the sum, so a small term that follows a
 * large running sum is kept rather than rounded away. A product whose factors are outside Dekker's range is
 * worked from its factors brought near 1, its error carried where it lies on the grid of doubles, and only that
 * product is rounded once where it does not; the sum is taken in order only when the carried one is not finite.
 */

import { twoProduct, twoSum } from "./double-double-math";
import { timesPowerOfTwo } from "./scaledNumber";

// Dekker's product and its error are exact while the split cannot overflow and the halves' products stay on the
// grid of 2⁻¹⁰⁷⁴: a half of an operand above 2⁻⁴⁸⁰ ends no lower than 2⁻⁵³³, so a product of halves no lower than 2⁻¹⁰⁶⁶.
const LARGEST_SPLIT_OPERAND = 2 ** 480;
const SMALLEST_SPLIT_OPERAND = 2 ** -480;

const isSplittable = (value: number): boolean => value === 0 || (Math.abs(value) < LARGEST_SPLIT_OPERAND && Math.abs(value) > SMALLEST_SPLIT_OPERAND);

/** `value` × 2^`shift` when that and the way back are exact, else null. */
function exactlyShifted(value: number, shift: number): number | null {
  const shifted = timesPowerOfTwo(value, shift);
  return Number.isFinite(shifted) && timesPowerOfTwo(shifted, -shift) === value ? shifted : null;
}

/** u·v and its rounding error, both exact, or null where the product overflows or its error falls off the grid. */
function exactProduct(u: number, v: number): readonly [number, number] | null {
  if (u === 0 || v === 0 || (isSplittable(u) && isSplittable(v))) return twoProduct(u, v);
  if (!Number.isFinite(u) || !Number.isFinite(v)) return null;
  const [uPower, vPower] = [Math.floor(Math.log2(Math.abs(u))), Math.floor(Math.log2(Math.abs(v)))];
  const [product, error] = twoProduct(timesPowerOfTwo(u, -uPower), timesPowerOfTwo(v, -vPower));
  const [shiftedProduct, shiftedError] = [exactlyShifted(product, uPower + vPower), exactlyShifted(error, uPower + vPower)];
  return shiftedProduct === null || shiftedError === null ? null : [shiftedProduct, shiftedError];
}

interface Carried {
  readonly sum: number;
  readonly carry: number;
}

function withProduct(state: Carried, u: number, v: number): Carried {
  const [product, productError] = exactProduct(u, v) ?? [u * v, 0];
  const [sum, sumError] = twoSum(state.sum, product);
  return { sum, carry: state.carry + (productError + sumError) };
}

/** Σ uₖ·vₖ by Dot2, each product carried exactly where it can be; the sum in order where the carried total is not finite. */
export function compensatedDot(u: readonly number[], v: readonly number[]): number {
  const factor = (at: number): number => v[at] ?? 0;
  const { sum, carry } = u.reduce<Carried>((state, entry, at) => withProduct(state, entry, factor(at)), { sum: 0, carry: 0 });
  const total = sum + carry;
  return Number.isFinite(total) ? total : u.reduce((inOrder, entry, at) => inOrder + entry * factor(at), 0);
}
