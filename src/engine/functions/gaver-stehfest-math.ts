/**
 * INVLAPLACE's rule: the inverse Laplace transform f(t) of F(s) by the Gaver–Stehfest method (Stehfest,
 * Comm. ACM 13(1), 1970, Algorithm 368; Abate & Whitt, INFORMS J. Comput. 18(4), 2006, §5), which samples F
 * at real s only: f(t) ≈ (ln 2 / t) Σₖ Vₖ F(k ln 2 / t), k = 1 … N, with
 * Vₖ = (−1)^(k + N/2) Σⱼ j^(N/2) (2j)! / ((N/2 − j)! j! (j − 1)! (k − j)! (2j − k)!), j = ⌊(k + 1)/2⌋ … min(k, N/2).
 * The weights alternate and grow to about 10⁹ at N = 16, so in double precision the answer holds a few
 * digits only; N = 16 is where truncation and rounding balance for smooth transforms. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { binarySplit, scaledSum } from "./scaled-sum-math";
import type { ScaledNumber } from "./scaledNumber";
import type { Read } from "./table-args";

/** F at a real s, or the error it answers there. */
export type Transform = (s: number) => Read<number>;

export const STEHFEST_TERMS = 16;

const factorial = (n: number): number => Array.from({ length: n }, (_, i) => i + 1).reduce((product, value) => product * value, 1);

/** Stehfest's weight Vₖ for N terms; exact, as every factor stays below 2^53. */
export function stehfestWeight(k: number, n: number): number {
  const half = n / 2;
  const first = Math.floor((k + 1) / 2);
  const js = Array.from({ length: Math.min(k, half) - first + 1 }, (_, i) => first + i);
  const sum = js.reduce(
    (total, j) => total + (j ** half * factorial(2 * j)) / (factorial(half - j) * factorial(j) * factorial(j - 1) * factorial(k - j) * factorial(2 * j - k)),
    0,
  );
  return (k + half) % 2 === 0 ? sum : -sum;
}

const WEIGHTS = Array.from({ length: STEHFEST_TERMS }, (_, i) => stehfestWeight(i + 1, STEHFEST_TERMS));

/** a·b·c as a mantissa near 1 and a binary exponent, never passing the number range. */
function scaledProduct(a: number, b: number, c: number): ScaledNumber {
  const parts = [a, b, c].map(binarySplit);
  return {
    mantissa: parts.reduce((product, part) => product * part.mantissa, 1),
    exponent: parts.reduce((sum, part) => sum + part.exponent, 0),
  };
}

// The largest sample s past which F's values (1/s and the like) would be subnormal, which the spreadsheet's
// arithmetic may flush to 0: t so small that STEHFEST_TERMS·ln 2/t passes it is #NUM!.
const LARGEST_SAMPLE = 2 ** 1022;

/** f(t) for t > 0, or the first error F answers; #NUM! for t ≤ 0 or t so small that a sample passes LARGEST_SAMPLE. */
export function inverseLaplace(transform: Transform, t: number): Read<number> {
  if (!(t > 0) || !Number.isFinite(t)) return NUM_ERROR;
  const step = Math.LN2 / t;
  if (STEHFEST_TERMS * step > LARGEST_SAMPLE) return NUM_ERROR;
  const parts: ScaledNumber[] = [];
  for (let k = 1; k <= STEHFEST_TERMS; k += 1) {
    const value = transform(k * step);
    if (isSpreadsheetErrorValue(value)) return value;
    if (!Number.isFinite(value)) return NUM_ERROR;
    parts.push(scaledProduct(WEIGHTS[k - 1] ?? 0, step, value));
  }
  const answer = scaledSum(parts);
  return Number.isFinite(answer) ? answer : NUM_ERROR;
}
