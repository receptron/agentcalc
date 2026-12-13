/**
 * Pure divisor rules for DIVISORS, DIVISORSIGMA and MOBIUS, matching SymPy's divisors,
 * divisor_sigma and mobius using the prime factorisation of an integer.
 */

import { factorInteger } from "./number-theory-math";

const EXACT_BITS = 53n;

/** The positive divisors of |n| in order, or null past the factoring budget. */
export function divisors(n: bigint): bigint[] | null {
  if (n === 0n) return [];
  const factors = factorInteger(n < 0n ? -n : n);
  if (!factors) return null;
  return factors
    .reduce<bigint[]>(
      (previous, [p, e]) => {
        const powers = Array.from({ length: e + 1 }, (_, i) => p ** BigInt(i));
        return powers.flatMap((power) => previous.map((d) => d * power));
      },
      [1n],
    )
    .sort((a, b) => Number(a - b));
}

/** The sum of kth powers of divisors, by multiplying prime-power geometric sums. */
export function divisorSigma(n: bigint, k: bigint): bigint | null {
  if (n < 1n || k < 0n) return null;
  if (n === 1n) return 1n;
  // Even the divisor n alone would overflow for a larger exponent.
  if (k > EXACT_BITS) return null;
  const factors = factorInteger(n);
  if (!factors) return null;
  return factors.reduce((product, [p, e]) => {
    if (k === 0n) return product * BigInt(e + 1);
    const ratio = p ** k;
    return product * ((ratio ** BigInt(e + 1) - 1n) / (ratio - 1n));
  }, 1n);
}

/** Möbius μ(n), zero for a repeated prime factor. */
export function mobius(n: bigint): bigint | null {
  if (n < 1n) return null;
  const factors = factorInteger(n);
  if (!factors) return null;
  return factors.some(([, e]) => e > 1) ? 0n : (-1n) ** BigInt(factors.length);
}
