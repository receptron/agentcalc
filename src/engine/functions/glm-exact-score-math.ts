/**
 * A Gaussian log or inverse fit's score per column, Σ x·w·(dμ/dη)·(y − μ), each term the exact product of its own
 * factors and the sum rounded once: rounded products such as w·μ·y lose more than a score whose terms cancel keeps. Pure.
 */

import { dyadicOf, dyadicScaled, exactTotal, productOf, type Dyadic } from "./dyadic-sum-math";
import type { ScaledScores } from "./glm-count-score-math";
import { scaledOf } from "./exact-residual-math";
import type { GlmData } from "./glm-math";

/** The factors whose product is a row's dμ/dη at its mean, each a double as it stands. */
export type SlopeFactors = (mean: number) => readonly number[];

const ZERO: Dyadic = { integer: 0n, power: 0 };
const negated = ({ integer, power }: Dyadic): Dyadic => ({ integer: -integer, power });

/** An exact total rounded once, its mantissa brought exactly near 1 as a count fit's score's is, so the covariance
 *  multiplying it does not overflow before its power of two is applied. */
const nearOne = (total: Dyadic): { mantissa: number; exponent: number } => {
  const { mantissa, exponent } = dyadicScaled(total);
  return mantissa === 0 ? { mantissa, exponent } : scaledOf(mantissa, exponent);
};

/** w·Π factors·(y − μ) exactly, a row's part of every column's term. */
function rowPart(weight: number, factors: readonly number[], outcome: number, mean: number): Dyadic {
  if (weight === 0) return ZERO;
  const residual = exactTotal([dyadicOf(outcome), negated(dyadicOf(mean))]);
  return [weight, ...factors].map(dyadicOf).reduce(productOf, residual);
}

/** Each column's score summed exactly and rounded once, divided by 2^exponent, the IRLS weights' common power. */
export function exactProductScores(data: GlmData, means: readonly number[], slopeFactors: SlopeFactors, exponent: number): ScaledScores {
  const parts = means.map((mean, row) => rowPart(data.weights[row] ?? 1, slopeFactors(mean), data.ys[row] ?? 0, mean));
  const sums = data.design.map((column) => nearOne(exactTotal(column.map((x, row) => (x === 0 ? ZERO : productOf(dyadicOf(x), parts[row] ?? ZERO))))));
  return { scaled: sums.map((sum) => sum.mantissa), exponents: sums.map((sum) => sum.exponent - exponent) };
}
