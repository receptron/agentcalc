/**
 * What Excel answers from a distribution's arguments alone, before any numerics: an error for an
 * argument outside the function's domain, a boundary value it gives without computing, or
 * undefined to compute. The numbers arrive as read, before counts and degrees of freedom are
 * truncated, since Excel refuses some (a negative Poisson count) before it truncates them.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

export type DomainAnswer = number | SpreadsheetError | undefined;

// Excel holds the hypergeometric counts in a 32-bit integer and refuses its largest value.
export const HYPERGEOMETRIC_COUNT_LIMIT = 2 ** 31 - 1;
// T.INV.2T reads a probability past 1 as the lower tail's mirror, up to (not including) 2.
const TWO_TAILED_PROBABILITY_LIMIT = 2;

const isOpenProbability = (p: number): boolean => p > 0 && p < 1;
const refusedIf = (refused: boolean): DomainAnswer => (refused ? NUM_ERROR : undefined);
const hasDegrees = (rawDf: number): boolean => Math.trunc(rawDf) >= 1;

/** BINOM.INV(trials, p, alpha): p and alpha strictly inside 0..1. */
export const binomInvDomain = ([trials = 0, p = 0, alpha = 0]: number[]): DomainAnswer =>
  refusedIf(Math.trunc(trials) < 0 || !isOpenProbability(p) || !isOpenProbability(alpha));

/** NEGBINOM.DIST(failures, successes, p): p strictly inside 0..1. */
export const negbinomDomain = ([failures = 0, successes = 0, p = 0]: number[]): DomainAnswer =>
  refusedIf(Math.trunc(failures) < 0 || Math.trunc(successes) < 1 || !isOpenProbability(p));

/** POISSON.DIST(events, mean): a negative count refused as written, before it is truncated. */
export const poissonDomain = ([events = 0, mean = 0]: number[]): DomainAnswer => refusedIf(events < 0 || mean < 0);

/** HYPGEOM.DIST(k, sample, successes, population): a count past the sample has mass 0, cumulative 1. */
export function hypergeomDomain(raw: number[], cumulative: boolean): DomainAnswer {
  const [k = 0, sample = 0, successes = 0, population = 0] = raw.map(Math.trunc);
  if (Math.max(k, population) >= HYPERGEOMETRIC_COUNT_LIMIT) return NUM_ERROR;
  if (population <= 0 || sample <= 0 || sample > population || successes <= 0 || successes > population) return NUM_ERROR;
  if (k > sample) return cumulative ? 1 : 0;
  return refusedIf(k < Math.max(0, sample - population + successes) || k > successes);
}

/** EXPON.DIST(x, lambda): lambda·x past the largest double refused. */
export const exponDomain = ([x = 0, rate = 0]: number[]): DomainAnswer => refusedIf(x < 0 || rate <= 0 || !Number.isFinite(rate * x));

/** GAMMA.DIST(x, alpha, beta): x/beta past the largest double refused, and the density at 0 for alpha up to 1. */
export function gammaDomain([x = 0, shape = 0, scale = 0]: number[], cumulative: boolean): DomainAnswer {
  if (x < 0 || shape <= 0 || scale <= 0 || !Number.isFinite(x / scale)) return NUM_ERROR;
  return refusedIf(!cumulative && x === 0 && shape <= 1);
}

/** WEIBULL.DIST(x, alpha, beta): (x/beta)^alpha past the largest double refused; the density at 0 for alpha 1 is 0. */
export function weibullDomain([x = 0, shape = 0, scale = 0]: number[], cumulative: boolean): DomainAnswer {
  if (x < 0 || shape <= 0 || scale <= 0 || !Number.isFinite((x / scale) ** shape)) return NUM_ERROR;
  return !cumulative && x === 0 && shape === 1 ? 0 : undefined;
}

/** BETA.INV(p, alpha, beta, A, B): p strictly inside 0..1. */
export const betaInvDomain = ([p = 0, alpha = 0, beta = 0]: number[], [lower = 0, upper = 1]: number[]): DomainAnswer =>
  refusedIf(alpha <= 0 || beta <= 0 || !isOpenProbability(p) || lower >= upper);

/** T.INV.2T(p, df): p strictly inside 0..2. */
export const tInvTwoTailedDomain = ([p = 0, rawDf = 0]: number[]): DomainAnswer => refusedIf(!hasDegrees(rawDf) || p <= 0 || p >= TWO_TAILED_PROBABILITY_LIMIT);

/** T.DIST(x, df, cumulative): the density with degrees of freedom truncating to 0 divides by them. */
export function tDistDomain([, rawDf = 0]: number[], cumulative: boolean): DomainAnswer {
  if (hasDegrees(rawDf)) return undefined;
  return !cumulative && Math.trunc(rawDf) === 0 ? DIV_ZERO_ERROR : NUM_ERROR;
}
