/**
 * The heterogeneity of studies as statsmodels' combine_effects measures it: Cochran's Q, I², and the
 * between-study variance τ² by DerSimonian-Laird or Paule-Mandel. Every variance is finite and above 0.
 *
 * Effects, variances and τ² are taken exactly, in units of 2^−1074, and every sum over the weights
 * 1/(v + τ²) is an exact fraction, each value rounded to a double once: no study is lost to cancellation,
 * underflow or overflow, and PM's equation has the sign it truly has.
 */

import { NUM_ERROR } from "../spreadsheet-errors";
import { nearestOf, over, plus, ratio, times, unitsOf, UNIT_EXPONENT, type Rational } from "./exactRational";
import { nearestFallingRoot } from "./falling-root-math";
import { inverseSums, scaledBy } from "./inverse-sums-math";
import type { Read } from "./table-args";

const UNIT_SHIFT = BigInt(UNIT_EXPONENT);
const PERCENT = 100n;
export const ZERO = ratio(0n, 1n);

/** The studies as whole numbers of 2^−1074. */
export interface ExactStudies {
  effects: readonly bigint[];
  variances: readonly bigint[];
}

export const exactStudies = (effects: readonly number[], variances: readonly number[]): ExactStudies => ({
  effects: effects.map(unitsOf),
  variances: variances.map(unitsOf),
});

/** With τ² = p/q units each weight is q·2^1074/dᵢ, dᵢ = Vᵢ·q + p; the sums are 2^exponent·(Σ1/dᵢ, ΣEᵢ/dᵢ,
 *  ΣEᵢ²/dᵢ numerators)/denominator. */
interface Sums {
  scale: bigint;
  exponent: bigint;
  denominator: bigint;
  one: bigint;
  first: bigint;
  second: bigint;
}

const freedomOf = (studies: ExactStudies): bigint => BigInt(studies.effects.length - 1);

function sumsAt({ effects, variances }: ExactStudies, tau2: Rational): Sums {
  const denominators = variances.map((variance) => variance * tau2.denominator + tau2.numerator);
  const sums = inverseSums(denominators, (index) => {
    const effect = effects[index] ?? 0n;
    return [1n, effect, effect * effect];
  });
  const [one = 0n, first = 0n, second = 0n] = sums.numerators;
  return { scale: tau2.denominator, exponent: sums.exponent, denominator: sums.denominator, one, first, second };
}

/** Cochran's Q with weights 1/(vᵢ + τ²), Σw·e² − (Σw·e)²/Σw, in units of 2^−1074. */
export function cochranQ(studies: ExactStudies, tau2: Rational): Rational {
  const { scale, exponent, denominator, one, first, second } = sumsAt(studies, tau2);
  return scaledBy(scale * (second * one - first * first), denominator * one, exponent);
}

/** Q − (k − 1), in units of 2^−1074. */
const excessOf = (studies: ExactStudies, q: Rational): Rational => ratio(q.numerator - ((freedomOf(studies) * q.denominator) << UNIT_SHIFT), q.denominator);

/** I² = (Q − (k − 1))/Q in percent, 0 when Q is at most k − 1. */
export function iSquared(studies: ExactStudies, q: Rational): number {
  const excess = excessOf(studies, q);
  return excess.numerator <= 0n ? 0 : nearestOf(ratio((excess.numerator * PERCENT) << UNIT_SHIFT, q.numerator), UNIT_EXPONENT);
}

/** DerSimonian-Laird: (Q − (k − 1))/(Σw − Σw²/Σw), 0 below 0, in units of 2^−1074. With s₁ = Σ1/Vᵢ and
 *  s₂ = Σ1/Vᵢ², Σw − Σw²/Σw is 2^1074·(s₁² − s₂)/s₁. */
export function dlTau2(studies: ExactStudies, q: Rational): Rational {
  const excess = excessOf(studies, q);
  if (excess.numerator <= 0n) return ZERO;
  const { exponent, denominator, one } = sumsAt(studies, ZERO);
  const squares = inverseSums(
    studies.variances.map((variance) => variance * variance),
    () => [1n],
  );
  const first = scaledBy(one, denominator, exponent);
  const second = scaledBy(squares.numerators[0] ?? 0n, squares.denominator, squares.exponent);
  const spread = plus(times(first, first), ratio(-second.numerator, second.denominator));
  return over(times(excess, first), times(ratio(1n << UNIT_SHIFT, 1n), spread));
}

const signOf = (value: Rational): number => Number(value.numerator > 0n) - Number(value.numerator < 0n);

/** Paule-Mandel: the double nearest the τ² at which Q with the variances raised by it is k − 1 (its estimating
 *  equation, which falls as τ² grows), or 0 when Q is at most k − 1 already; combine_effects stops within atol
 *  1e-5 of the equation's value. Searched for from the largest variance's power of two, since a τ² far from the
 *  variances makes every exact weight long. #NUM! when the equation is still above 0 at the largest double. */
export function pmTau2(studies: ExactStudies): Read<number> {
  const signAt = (tau2: Rational): number => signOf(excessOf(studies, cochranQ(studies, tau2)));
  if (signAt(ZERO) <= 0) return 0;
  const largest = studies.variances.reduce((most, variance) => (variance > most ? variance : most), 0n);
  return nearestFallingRoot(signAt, largest.toString(2).length - 1 - UNIT_EXPONENT) ?? NUM_ERROR;
}
