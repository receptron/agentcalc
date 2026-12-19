/**
 * A sum of products taken in order, kept from overflowing early where its true value is finite. Pure.
 */

type Factor = (term: number) => number;

const sumOfProducts = (count: number, left: Factor, right: Factor, shrink: number): number =>
  Array.from({ length: count }, (_, term) => term).reduce((sum, term) => sum + left(term) * shrink * right(term), 0);

/** Each product past 2^(count bits + right's bits + 1) cannot sum past the largest number. */
function rescueShift(count: number, right: Factor): number {
  const largestRight = Array.from({ length: count }, (_, term) => Math.abs(right(term))).reduce((largest, value) => Math.max(largest, value), 0);
  return Math.ceil(Math.log2(Math.max(count, 1))) + Math.max(0, Math.ceil(Math.log2(largestRight))) + 1;
}

/** Σ left(t)·right(t) for t below count, in that order. Where that overflows, the sum is taken again with each
 *  left factor divided by a power of two, exactly, and multiplied back: a sum whose order alone overflowed
 *  comes out finite, and one past the largest number is still infinite. */
export function orderedDot(count: number, left: Factor, right: Factor): number {
  const direct = sumOfProducts(count, left, right, 1);
  if (Number.isFinite(direct)) return direct;
  const shift = rescueShift(count, right);
  return sumOfProducts(count, left, right, 2 ** -shift) * 2 ** shift;
}
