/**
 * The power of two a Gaussian identity GLM divides a design column by. The least-squares fit needs every entry, so the
 * column takes exactNearOneExponent where the scaled entries' squares and products with the outcomes stay in range;
 * anywhere else it takes nearOneExponent, as every other fit does. Pure.
 */

import { exactNearOneExponent, nearOneExponent } from "./pairScale";
import { timesPowerOfTwo } from "./scaledNumber";

// The largest double's power, less the headroom pairScale keeps for a scaled entry's own products.
const LARGEST_POWER = 1023;
const ENTRY_HEADROOM_POWER = 240;
const PRODUCT_LIMIT = 2 ** (LARGEST_POWER - ENTRY_HEADROOM_POWER);

const largestMagnitude = (values: readonly number[]): number => values.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0);

/** Whether every value divided by 2^exponent and multiplied back is itself. */
const keepsEvery = (values: readonly number[], exponent: number): boolean =>
  values.every((value) => timesPowerOfTwo(timesPowerOfTwo(value, -exponent), exponent) === value);

/** The exponent of a column fitted against `ys`, chosen as the header says. */
export function gaussianIdentityExponent(values: readonly number[], ys: readonly number[]): number {
  const exact = exactNearOneExponent(values);
  const largestEntry = largestMagnitude(values.map((value) => timesPowerOfTwo(value, -exact)));
  const largestSum = Math.max(largestEntry, largestMagnitude(ys)) * largestEntry * values.length;
  return keepsEvery(values, exact) && largestSum < PRODUCT_LIMIT ? exact : nearOneExponent(values);
}
