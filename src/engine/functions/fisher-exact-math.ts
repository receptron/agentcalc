/**
 * FISHER.TEST's rule: the p value of Fisher's exact test of a 2×2 table, as scipy.stats.fisher_exact
 * answers it. With the margins fixed, the top-left count follows a hypergeometric distribution; a
 * tail is summed from its far end only as far as its terms still count, so a large table costs
 * little and a small p keeps its digits.
 */

import { hypergeometricPmf, type Hypergeometric } from "./distribution-families-math";
import type { TestResult } from "./testResult";

export type FisherAlternative = "two-sided" | "less" | "greater";
export const FISHER_ALTERNATIVES: readonly FisherAlternative[] = ["two-sided", "less", "greater"];

// scipy counts a table as likely as the observed one when its probability is within this share above it.
const RELATIVE_TIE = 1e-14;
// A tail's terms fall away from the mode; past this share of the sum so far they no longer count.
const NEGLIGIBLE = 1e-20;

interface Margins {
  draws: Hypergeometric;
  lowest: number;
  highest: number;
  mode: number;
}

/** The hypergeometric law of the top-left count a, with rows n1 = a + b and n2 = c + d and first
 *  column n = a + c fixed; the mode as scipy takes it, in exact integers (the product passes 2^53). */
function marginsOf([a, b, c, d]: readonly number[]): Margins {
  const [n1, n2, n] = [a + b, c + d, a + c];
  const draws = { sampleSize: n, successes: n1, population: n1 + n2 };
  return { draws, lowest: Math.max(0, n - n2), highest: Math.min(n, n1), mode: Number((BigInt(n + 1) * BigInt(n1 + 1)) / BigInt(n1 + n2 + 2)) };
}

/** Σ P(X = x) from `start` outward by `step` (away from the mode), until the support ends or the terms
 *  no longer count. */
function tailFrom(start: number, step: 1 | -1, margins: Margins): number {
  const sum = { total: 0 };
  for (let x = start; x >= margins.lowest && x <= margins.highest; x += step) {
    const term = hypergeometricPmf(x, margins.draws);
    sum.total += term;
    if (term <= NEGLIGIBLE * sum.total) break;
  }
  return sum.total;
}

/** P(X ≤ a): the lower tail itself below the mode, otherwise 1 less the tail above a. */
const lowerTail = (a: number, margins: Margins): number => (a < margins.mode ? tailFrom(a, -1, margins) : 1 - tailFrom(a + 1, 1, margins));

/** P(X ≥ a): the upper tail itself above the mode, otherwise 1 less the tail below a. */
const upperTail = (a: number, margins: Margins): number => (a > margins.mode ? tailFrom(a, 1, margins) : 1 - tailFrom(a - 1, -1, margins));

/** The first x beyond the mode, moving by `step`, whose probability is at most `threshold`, or null:
 *  a binary search, the probabilities falling monotonically that way. */
function firstAtMost(threshold: number, step: 1 | -1, margins: Margins): number | null {
  const end = step === 1 ? margins.highest : margins.lowest;
  if (hypergeometricPmf(end, margins.draws) > threshold) return null;
  const bracket = { near: margins.mode, far: end };
  while (Math.abs(bracket.far - bracket.near) > 1) {
    const middle = Math.trunc((bracket.near + bracket.far) / 2);
    if (hypergeometricPmf(middle, margins.draws) > threshold) bracket.near = middle;
    else bracket.far = middle;
  }
  return bracket.far;
}

/** Two-sided: the probability of every table no more likely than the observed one. */
function twoSided(a: number, margins: Margins): number {
  const [observed, atMode] = [hypergeometricPmf(a, margins.draws), hypergeometricPmf(margins.mode, margins.draws)];
  if (Math.abs(observed - atMode) <= RELATIVE_TIE * Math.max(observed, atMode)) return 1;
  const step = a < margins.mode ? 1 : -1;
  const near = a < margins.mode ? lowerTail(a, margins) : upperTail(a, margins);
  const far = firstAtMost(observed * (1 + RELATIVE_TIE), step, margins);
  return Math.min(1, near + (far === null ? 0 : tailFrom(far, step, margins)));
}

/** FISHER.TEST over the counts a, b, c, d of the table [[a, b], [c, d]], whole and not negative. A
 *  row or column of zeros leaves nothing to test: 1, as scipy. "less" is P(X ≤ a), "greater" P(X ≥ a). */
function fisherExact(counts: readonly number[], alternative: FisherAlternative): number {
  const [a = 0, b = 0, c = 0, d = 0] = counts;
  if (a + b === 0 || c + d === 0 || a + c === 0 || b + d === 0) return 1;
  const margins = marginsOf([a, b, c, d]);
  if (alternative === "less") return Math.min(1, lowerTail(a, margins));
  if (alternative === "greater") return Math.min(1, upperTail(a, margins));
  return twoSided(a, margins);
}

/** The sample odds ratio a·d / (b·c), scipy.stats.fisher_exact's statistic: infinite when b·c is 0,
 *  NaN for a row or column of zeros, as scipy. */
function sampleOddsRatio(counts: readonly number[]): number {
  const [a = 0, b = 0, c = 0, d = 0] = counts;
  if (a + b === 0 || c + d === 0 || a + c === 0 || b + d === 0) return Number.NaN;
  return c > 0 && b > 0 ? (a * d) / (c * b) : Infinity;
}

/** FISHER.TEST's odds ratio beside its p value. */
export const fisherTest = (counts: readonly number[], alternative: FisherAlternative): TestResult => ({
  statistic: sampleOddsRatio(counts),
  pvalue: fisherExact(counts, alternative),
});
