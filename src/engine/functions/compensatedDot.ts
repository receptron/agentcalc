/**
 * Σ uₖ·vₖ as if worked in twice a double's precision, then rounded (Ogita, Rump and Oishi's Dot2): each
 * product's and each addition's rounding error is carried beside the sum, so a small term that follows a
 * large running sum is kept rather than rounded away, while every entry is within 2^±480; outside it the sum is
 * taken in order, and a small term there may still be lost.
 */

import { twoProduct, twoSum } from "./double-double-math";

// Dekker's product and its error are exact while the split cannot overflow and the halves' products stay on the
// grid of 2⁻¹⁰⁷⁴: a half of an operand above 2⁻⁴⁸⁰ ends no lower than 2⁻⁵³³, so a product of halves no lower than 2⁻¹⁰⁶⁶.
const LARGEST_SPLIT_OPERAND = 2 ** 480;
const SMALLEST_SPLIT_OPERAND = 2 ** -480;

const isSplittable = (value: number): boolean => value === 0 || (Math.abs(value) < LARGEST_SPLIT_OPERAND && Math.abs(value) > SMALLEST_SPLIT_OPERAND);

interface Carried {
  readonly sum: number;
  readonly carry: number;
}

function withProduct(state: Carried, u: number, v: number): Carried {
  const [product, productError] = twoProduct(u, v);
  const [sum, sumError] = twoSum(state.sum, product);
  return { sum, carry: state.carry + (productError + sumError) };
}

/** Σ uₖ·vₖ by Dot2 where every entry is in Dekker's range; else the sum in order, as it can then not be carried exactly. */
export function compensatedDot(u: readonly number[], v: readonly number[]): number {
  const factor = (at: number): number => v[at] ?? 0;
  if (!u.every((entry, at) => isSplittable(entry) && isSplittable(factor(at)))) {
    return u.reduce((sum, entry, at) => sum + entry * factor(at), 0);
  }
  const { sum, carry } = u.reduce<Carried>((state, entry, at) => withProduct(state, entry, factor(at)), { sum: 0, carry: 0 });
  return sum + carry;
}
