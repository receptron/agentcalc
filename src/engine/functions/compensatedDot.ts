/**
 * Σ uₖ·vₖ as if worked in twice a double's precision, then rounded (Ogita, Rump and Oishi's Dot2): each
 * product's and each addition's rounding error is carried beside the sum, so a small term that follows a
 * large running sum is kept rather than rounded away. A product whose factors are outside Dekker's range is
 * worked from its factors brought near 1, its error rounded once where it falls off the grid of doubles, and the
 * product itself rounded once, with no error, where it cannot be scaled back; the sum is taken in order only when the
 * carried one is not finite.
 */

import { twoProduct, twoSum } from "./double-double-math";
import { timesPowerOfTwo } from "./scaledNumber";

// Dekker's product and its error are exact while the split cannot overflow and the halves' products stay on the
// grid of 2⁻¹⁰⁷⁴: a half of an operand above 2⁻⁴⁸⁰ ends no lower than 2⁻⁵³³, so a product of halves no lower than 2⁻¹⁰⁶⁶.
const LARGEST_SPLIT_OPERAND = 2 ** 480;
const SMALLEST_SPLIT_OPERAND = 2 ** -480;

const isSplittable = (value: number): boolean => Math.abs(value) < LARGEST_SPLIT_OPERAND && Math.abs(value) > SMALLEST_SPLIT_OPERAND;

const binaryPower = (value: number): number => Math.floor(Math.log2(Math.abs(value)));

/** `value` × 2^`shift` when that and the way back are exact, else null. */
function exactlyShifted(value: number, shift: number): number | null {
  const shifted = timesPowerOfTwo(value, shift);
  return Number.isFinite(shifted) && timesPowerOfTwo(shifted, -shift) === value ? shifted : null;
}

/** u·v and its rounding error: exact for factors in Dekker's range; else worked from the factors scaled near 1, the
 *  error rounded once where it falls off the grid, and the product rounded once with no error where it cannot come back. */
export function productWithError(u: number, v: number): readonly [number, number] {
  if (u === 0 || v === 0 || !Number.isFinite(u) || !Number.isFinite(v)) return [u * v, 0];
  if (isSplittable(u) && isSplittable(v)) return twoProduct(u, v);
  const [uPower, vPower] = [binaryPower(u), binaryPower(v)];
  const [product, error] = twoProduct(timesPowerOfTwo(u, -uPower), timesPowerOfTwo(v, -vPower));
  const shifted = exactlyShifted(product, uPower + vPower);
  return shifted === null ? [u * v, 0] : [shifted, timesPowerOfTwo(error, uPower + vPower)];
}

/** p + q and its rounding error, the larger taken first where the plain order's back subtraction would overflow. */
function sumWithError(p: number, q: number): readonly [number, number] {
  const [sum, error] = twoSum(p, q);
  if (Number.isFinite(error) || !Number.isFinite(sum)) return [sum, error];
  const [large, small] = Math.abs(p) >= Math.abs(q) ? [p, q] : [q, p];
  return [sum, small - (sum - large)];
}

interface Carried {
  readonly sum: number;
  readonly carry: number;
}

function withProduct(state: Carried, u: number, v: number): Carried {
  const [product, productError] = productWithError(u, v);
  const [sum, sumError] = sumWithError(state.sum, product);
  return { sum, carry: state.carry + (productError + sumError) };
}

/** Σ uₖ·vₖ by Dot2, each product carried exactly where it can be; the sum in order where the carried total is not finite. */
export function compensatedDot(u: readonly number[], v: readonly number[]): number {
  const factor = (at: number): number => v[at] ?? 0;
  const { sum, carry } = u.reduce<Carried>((state, entry, at) => withProduct(state, entry, factor(at)), { sum: 0, carry: 0 });
  const total = sum + carry;
  return Number.isFinite(total) ? total : u.reduce((inOrder, entry, at) => inOrder + entry * factor(at), 0);
}
