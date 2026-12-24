/**
 * Sums of products with the binary exponent carried apart from the mantissa, so a product or a running sum past the
 * largest double, or below the smallest, is kept until the answer is formed. Each step rounds as a double's would. Pure.
 */

import { normalised, plainValue, timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

const ZERO: ScaledNumber = { mantissa: 0, exponent: 0 };

const binadeOf = (value: number): number => Math.floor(Math.log2(Math.abs(value)));

/** The product of finite factors, each mantissa brought near 1 by a power of two first. */
export function wideProduct(factors: readonly ScaledNumber[]): ScaledNumber {
  if (factors.some((factor) => factor.mantissa === 0)) return ZERO;
  return factors.reduce<ScaledNumber>(
    (product, factor) => {
      const exponent = binadeOf(factor.mantissa);
      const mantissa = product.mantissa * timesPowerOfTwo(factor.mantissa, -exponent);
      return normalised({ mantissa, exponent: product.exponent + factor.exponent + exponent });
    },
    { mantissa: 1, exponent: 0 },
  );
}

/** a + b, both brought to the larger exponent before they are added. */
export function wideAdd(a: ScaledNumber, b: ScaledNumber): ScaledNumber {
  if (a.mantissa === 0) return b;
  if (b.mantissa === 0) return a;
  const top = Math.max(a.exponent, b.exponent);
  const mantissa = timesPowerOfTwo(a.mantissa, a.exponent - top) + timesPowerOfTwo(b.mantissa, b.exponent - top);
  return normalised({ mantissa, exponent: top });
}

/** A double as a scaled number. */
export const scaledOf = (value: number): ScaledNumber => ({ mantissa: value, exponent: 0 });

/** Σₖ of the products of each term's factors, as a double: past the largest double it is infinite, below the
 *  smallest 0, as the answer itself is. */
export const wideSumOfProducts = (terms: readonly (readonly ScaledNumber[])[]): number =>
  plainValue(terms.reduce<ScaledNumber>((sum, factors) => wideAdd(sum, wideProduct(factors)), ZERO));
