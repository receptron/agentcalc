/**
 * GAMMA, PERMUTATIONA and BINOM.DIST.RANGE, as Microsoft's pages define them. Pure: numbers in, a
 * number or #NUM! out.
 */

import { finiteOrNum, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { logGamma } from "./special-functions";
import { binomialCdf, binomialPmf } from "./distribution-families-math";
import { exactPower, isCountable } from "./integer-math";

type Result = number | SpreadsheetError;

// Γ(171) = 170! is the largest whole Γ a double holds.
const LARGEST_WHOLE_GAMMA = 171;
const MAX_SUMMED_TERMS = 1000;
const CERTAINTY = 1;

/** Γ(x): from logGamma above 0, by reflection (π / (sin πx · Γ(1−x))) below; #NUM! at 0, at the
 *  negative integers, and past the largest Γ a number holds. */
export function gammaOf(x: number): Result {
  if (x <= 0 && Number.isInteger(x)) return NUM_ERROR;
  // Γ(n) = (n−1)! exactly for a whole n, where exp(logGamma) carries a rounding error (GAMMA(5) = 24).
  if (Number.isInteger(x) && x <= LARGEST_WHOLE_GAMMA)
    return Array.from({ length: x - 1 }, (_, index) => index + 1).reduce((product, factor) => product * factor, 1);
  // logGamma loses digits near 0 (and overflows below 1e-17), so Γ(x) = Γ(x+1)/x there.
  if (x > 0) return finiteOrNum(x < 1 ? Math.exp(logGamma(x + 1)) / x : Math.exp(logGamma(x)));
  return finiteOrNum(Math.PI / (Math.sin(Math.PI * x) * Math.exp(logGamma(1 - x))));
}

/** PERMUTATIONA: number^chosen, both truncated, exact before one rounding (0^k is 0); #NUM! for a
 *  number Excel does not count or a chosen that is negative or not finite. */
export function permutationsWithRepetition(number: number, chosen: number): Result {
  const [n, k] = [Math.trunc(number), Math.trunc(chosen)];
  return !isCountable(n) || !Number.isFinite(k) || k < 0 ? NUM_ERROR : exactPower(n, k);
}

/** The binomial terms a range is worked from: one probability, or a cumulative one. A test passes its
 *  own to count how many of each a range asks for. */
export interface BinomialTerms {
  pmf: (successes: number, trials: number, p: number) => number;
  cdf: (successes: number, trials: number, p: number) => number;
}

const BINOMIAL_TERMS: BinomialTerms = { pmf: binomialPmf, cdf: binomialCdf };

/** BINOM.DIST.RANGE: the probability of `low` to `high` successes in `trials` (all truncated);
 *  #NUM! for trials below 0, a probability outside 0–1, or bounds outside 0..trials or reversed. */
export function binomialRange(trials: number, probability: number, low: number, high = low, terms: BinomialTerms = BINOMIAL_TERMS): Result {
  const [n, s, s2] = [Math.trunc(trials), Math.trunc(low), Math.trunc(high)];
  const outside = n < 0 || probability < 0 || probability > 1 || s < 0 || s > n || s2 < s || s2 > n;
  if (outside) return NUM_ERROR;
  // A short range is summed term by term; a long one is a difference of two cumulative values, so a
  // call over millions of trials answers at once and without the error of a long sum.
  // Rounding in either way can carry the whole range a few units past 1; a probability stops there.
  if (s2 - s < MAX_SUMMED_TERMS)
    return Math.min(
      CERTAINTY,
      Array.from({ length: s2 - s + 1 }, (_, offset) => terms.pmf(s + offset, n, probability)).reduce((sum, p) => sum + p, 0),
    );
  return finiteOrNum(Math.min(CERTAINTY, terms.cdf(s2, n, probability) - (s === 0 ? 0 : terms.cdf(s - 1, n, probability))));
}
