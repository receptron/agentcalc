/**
 * P(pB > pA) for two beta arms by the finite sum over B's whole α (Evan Miller's formula). The first term is
 * B(αA, βA + βB)/B(αA, βA), from `logBetaShiftRatio`, and each next is the last times
 * (αA + i)(βB + i)/((αA + βA + βB + i)(1 + i)), so no term differences two large ln B values. The terms are carried as a
 * mantissa times a power of 2, which rescales exactly, so a first term below the smallest double still starts the walk. Pure.
 */

import type { BetaShape } from "./beta-quadrature-math";
import { logBetaShiftRatio, quotientOverSum } from "./beta-shift-ratio-math";

// Each step multiplies a term by at most the largest double, so a first term below e^(−LOG_RANGE · αB) leaves every
// term, and their sum, below the smallest double; past it the first term's power of 2 is finite and its exponential exact.
const LOG_RANGE = Math.log(Number.MAX_VALUE) - Math.log(Number.MIN_VALUE);

/** mantissa · 2^exponent. */
interface ScaledTerm {
  mantissa: number;
  exponent: number;
}

/** x · 2^k, the power taken in two halves so neither overflows nor underflows before the product does. */
const timesPowerOfTwo = (x: number, k: number): number => x * 2 ** Math.ceil(k / 2) * 2 ** Math.floor(k / 2);

/** The term with its mantissa moved near 1 by a power of 2; a zero or non-finite mantissa is left as it is. */
function normalized({ mantissa, exponent }: ScaledTerm): ScaledTerm {
  if (mantissa === 0 || !Number.isFinite(mantissa)) return { mantissa, exponent };
  const shift = Math.floor(Math.log2(mantissa));
  return { mantissa: timesPowerOfTwo(mantissa, -shift), exponent: exponent + shift };
}

/** e^logTerm as a scaled term, the exponent split off before the exponential so it neither underflows nor overflows. */
function fromLog(logTerm: number): ScaledTerm {
  if (!Number.isFinite(logTerm)) return { mantissa: Math.exp(logTerm), exponent: 0 };
  const exponent = Math.floor(logTerm / Math.LN2);
  return normalized({ mantissa: Math.exp(logTerm - exponent * Math.LN2), exponent });
}

/** The ratio of term i + 1 to term i as (αA + i)/(1 + i) times (βB + i)/(αA + βA + βB + i), the second at most 1 and
 *  formed without the sum of shapes overflowing, applied to half the mantissa so the product stays finite. */
function nextTerm(term: ScaledTerm, a: BetaShape, b: BetaShape, i: number): ScaledTerm {
  const rise = (a.alpha + i) / (1 + i);
  const share = quotientOverSum(b.beta + i, a.alpha + i, a.beta + b.beta);
  return normalized({ mantissa: (term.mantissa / 2) * rise * share, exponent: term.exponent + 1 });
}

/** The sum and the term held at the larger power of 2, the smaller rounded once onto it. */
function plus(sum: ScaledTerm, term: ScaledTerm): ScaledTerm {
  const exponent = Math.max(sum.exponent, term.exponent);
  const mantissa = timesPowerOfTwo(sum.mantissa, sum.exponent - exponent) + timesPowerOfTwo(term.mantissa, term.exponent - exponent);
  return normalized({ mantissa, exponent });
}

/** P(pB > pA) by the exact sum, kept within [0, 1]. The terms are added as scaled terms and rounded to a double once,
 *  so a sum below the smallest normal double keeps the digits its terms carry. */
export function exactBBeatsA(a: BetaShape, b: BetaShape): number {
  const logStart = logBetaShiftRatio(a.alpha, a.beta, b.beta);
  if (logStart < -LOG_RANGE * b.alpha) return 0;
  const start = fromLog(logStart);
  const { sum } = Array.from({ length: b.alpha }, (_, i) => i).reduce(
    (walk, i) => {
      const term = i === 0 ? start : nextTerm(walk.term, a, b, i - 1);
      return { term, sum: plus(walk.sum, term) };
    },
    { term: start, sum: { mantissa: 0, exponent: -Infinity } },
  );
  return Math.min(1, timesPowerOfTwo(sum.mantissa, sum.exponent));
}
