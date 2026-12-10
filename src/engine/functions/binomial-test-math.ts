/**
 * BINOM.TEST's rule: scipy.stats.binomtest's exact p value of k successes in n trials at the
 * proportion p. The two-sided p value sums the probabilities no larger than the observed one, found
 * on the far side of the mode by scipy's binary search with scipy's relative tolerance.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { binomialCdf, binomialPmf, binomialUpper } from "./distribution-families-math";
import type { FisherAlternative } from "./fisher-exact-math";

// scipy's rerr: a probability within this factor of the observed one counts as no larger.
const RELATIVE_ERROR = 1 + 1e-7;

interface Binomial {
  trials: number;
  p: number;
}

const pmf = ({ trials, p }: Binomial, x: number): number => binomialPmf(x, trials, p);
const atMost = ({ trials, p }: Binomial, x: number): number => (x < 0 ? 0 : binomialCdf(x, trials, p));
const above = ({ trials, p }: Binomial, x: number): number => binomialUpper(x, trials, p);

/** scipy's _binary_search_for_binom_tst: the i in [low, high] with a(i) ≤ d < a(i + 1), for `a`
 *  increasing there; low − 1 when even a(low) is past d. */
function lastAtMost(a: (x: number) => number, d: number, low: number, high: number): number {
  if (low >= high) return a(low) <= d ? low : low - 1;
  const middle = low + Math.floor((high - low) / 2);
  const value = a(middle);
  if (value < d) return lastAtMost(a, d, middle + 1, high);
  if (value > d) return lastAtMost(a, d, low, middle - 1);
  return middle;
}

/** Both tails of k: the observed side, and the terms past the mode no likelier than k. */
function twoSided(binomial: Binomial, k: number): number {
  const { trials, p } = binomial;
  const limit = pmf(binomial, k) * RELATIVE_ERROR;
  if (k < p * trials) {
    const index = lastAtMost((x) => -pmf(binomial, x), -limit, Math.ceil(p * trials), trials);
    const farTerms = trials - index + (limit === pmf(binomial, index) ? 1 : 0);
    return atMost(binomial, k) + above(binomial, trials - farTerms);
  }
  const index = lastAtMost((x) => pmf(binomial, x), limit, 0, Math.floor(p * trials));
  return atMost(binomial, index) + above(binomial, k - 1);
}

const isValid = (k: number, trials: number, p: number): boolean =>
  trials >= 1 && trials <= Number.MAX_SAFE_INTEGER && k >= 0 && k <= trials && p >= 0 && p <= 1;

/** The p value of k successes in n whole trials at p; k out of range, n below 1 or past 2^53, or p outside [0, 1], is #NUM!. */
export function binomialTest(k: number, trials: number, p: number, alternative: FisherAlternative): number | SpreadsheetError {
  if (!isValid(k, trials, p)) return NUM_ERROR;
  const binomial = { trials, p };
  if (alternative === "less") return atMost(binomial, k);
  if (alternative === "greater") return above(binomial, k - 1);
  return Math.min(1, twoSided(binomial, k));
}
