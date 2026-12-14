/**
 * Whether a move lowers a least-squares residual, and the residual's norm, worked on scaled numbers (mantissa ·
 * 2^exponent) so that no step overflows or underflows where the answer does not. Pure.
 */

import type { Matrix } from "./matrix-math";
import { productPieces, scaledOf, scaledSum, scaledSumOfProducts, sumOfProducts, type Piece } from "./exact-residual-math";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";

// 4·ε = 2^-50: the rounding bound on the change, as a power of two so it scales a mantissa exactly.
const NOISE_EXPONENT = -50;

const negated = ({ mantissa, exponent }: ScaledNumber): ScaledNumber => ({ mantissa: -mantissa, exponent });
const magnitude = ({ mantissa, exponent }: ScaledNumber): ScaledNumber => ({ mantissa: Math.abs(mantissa), exponent });

/** Row i's terms of ‖A·d‖² − 2·(A·d)·r + 4·ε·|A·d|·(|A·d| + |r|), for m = (A·d)ᵢ and r = rᵢ. */
function rowTerms(moved: ScaledNumber, residual: number): Piece[] {
  if (moved.mantissa === 0) return [];
  const r = scaledOf(residual);
  const noise = { mantissa: Math.abs(moved.mantissa), exponent: moved.exponent + NOISE_EXPONENT };
  return [
    ...productPieces(moved, moved),
    ...productPieces(moved, negated(r)),
    ...productPieces(moved, negated(r)),
    ...productPieces(noise, magnitude(moved)),
    ...productPieces(noise, magnitude(r)),
  ];
}

/** Whether moving x from `from` to `to` lowers ‖y − A·x‖ by more than rounding, given `residual` = y − A·from rounded
 *  once. With A·d = A·to − A·from, each row rounded once, the change in ‖r‖² is ‖A·d‖² − 2·(A·d)·r; it must fall
 *  below the rounding that A·d and r carry, 4·ε·Σᵢ |(A·d)ᵢ|·(|(A·d)ᵢ| + |rᵢ|). The whole test is one exact sum, so a
 *  large unchanged residual entry cannot hide the change, and A·d may lie past either end of the number range. */
export function lowersResidual(a: Matrix, residual: readonly number[], from: readonly number[], to: readonly number[]): boolean {
  const both = [...to, ...from.map((value) => -value)];
  if (![...both, ...residual, ...a.flat()].every(Number.isFinite)) return false;
  const terms = a.flatMap((row, at) => rowTerms(scaledSumOfProducts(0, [...row, ...row], both), residual[at] ?? 0));
  return scaledSum(terms).mantissa < 0;
}

/** ‖y − A·x‖ from each residual entry rounded once to 53 bits but kept scaled, so entries below the smallest number
 *  still add up to a norm that is not; the squares are summed exactly, so their order cannot round the norm past the
 *  largest number. Infinity past it. */
export function residualNorm(a: Matrix, y: readonly number[], x: readonly number[]): number {
  const negatedX = x.map((value) => -value);
  const entries = y.map((value, row) => scaledSumOfProducts(value, a[row] ?? [], negatedX)).filter(({ mantissa }) => mantissa !== 0);
  if (entries.length === 0) return 0;
  const largest = entries.reduce((most, { exponent }) => Math.max(most, exponent), -Infinity);
  const relative = entries.map(({ mantissa, exponent }) => timesPowerOfTwo(mantissa, exponent - largest));
  const squares = sumOfProducts(0, relative, relative);
  return timesPowerOfTwo(Math.sqrt(squares), largest);
}
