/**
 * λ = a − (a + b)·x (= (a + b)·y − b with y = 1 − x), the distance from the mean that the large-shape
 * expansion is written in. Near the mean the product (a + b)·x is almost a, so its rounding error is most
 * of λ: with shapes near 1e12 a rounded product leaves λ only a few digits. The product and the sum a + b
 * are carried as exact pairs of doubles (Dekker's and Knuth's error-free transforms) instead.
 */

import { twoProduct, twoSum } from "./double-double-math";

const HALF = 0.5;
const SPLIT_LIMIT = 2 ** 990;
const RESCALE = 2 ** 600;

/** (a + b)·t exactly as far as the result needs: the product's double and what is left over. */
function scaledSum(a: number, b: number, t: number): [number, number] {
  const [sum, sumError] = twoSum(a, b);
  const [product, productError] = twoProduct(sum, t);
  return [product, productError + sumError * t];
}

/** λ from whichever of x and y = 1 − x is the smaller, since that one carries its digits. */
export function exactLambda(a: number, b: number, x: number, y: number): number {
  // Splitting overflows past about 2^996, and a + b past the largest number; λ scales with the shapes,
  // so very large shapes are taken down by an exact power of two and the answer taken back up.
  if (Math.max(a, b) > SPLIT_LIMIT && Number.isFinite(a) && Number.isFinite(b)) return RESCALE * exactLambda(a / RESCALE, b / RESCALE, x, y);
  if (x <= HALF) {
    const [product, rest] = scaledSum(a, b, x);
    return a - product - rest;
  }
  const [product, rest] = scaledSum(a, b, y);
  return product - b + rest;
}
