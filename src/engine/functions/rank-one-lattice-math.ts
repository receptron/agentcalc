/**
 * A deterministic quasi-Monte Carlo mean over the unit cube, as Genz's method takes it: Richtmyer's rank-one
 * lattice (the fractional parts of n·√pⱼ), periodised by the tent map, under a fixed set of shifts whose spread
 * estimates the error. The points double until the estimate is within tolerance or the budget is spent. Pure.
 */

import { sievingPrimes } from "./number-theory-math";
import { uniformStream } from "./random-math";

/** Integrands of up to this many variables have a generator. */
export const LATTICE_DIMENSION_CAP = 19;
/** The error estimate the points double until they meet. */
export const LATTICE_TOLERANCE = 5e-6;
const SHIFTS = 10;
const FIRST_POINTS = 256;
// Points per shift times variables the budget allows, so that the cost of a point is bounded whatever its size.
const POINT_VARIABLE_BUDGET = 2 ** 17;
// Three standard errors of the shifts' mean.
const ERROR_FACTOR = 3;
// Enough primes for the generator.
const PRIME_LIMIT = 100;
// The shifts are uniform draws from this fixed seed: deterministic, yet independent uniform shifts, which is what
// randomised QMC's error estimate from their spread assumes.
const SHIFT_SEED = 84;

const fractional = (x: number): number => x - Math.floor(x);
const PRIMES = sievingPrimes(PRIME_LIMIT);
const GENERATOR = PRIMES.slice(0, LATTICE_DIMENSION_CAP).map((prime) => fractional(Math.sqrt(prime)));
const shiftDraws = uniformStream(SHIFT_SEED);
const SHIFT_SETS = Array.from({ length: SHIFTS }, () => Array.from({ length: LATTICE_DIMENSION_CAP }, shiftDraws));

/** The n-th lattice point under shift set `set`, folded by the tent map so the integrand is periodic. */
const latticePoint = (n: number, set: readonly number[], dimension: number): number[] =>
  Array.from({ length: dimension }, (_, j) => Math.abs(2 * fractional(n * (GENERATOR[j] ?? 0) + (set[j] ?? 0)) - 1));

/** Each shift's running sum, extended over the points from `from` up to (not including) `to`. */
function extendSums(sums: number[], range: { from: number; to: number }, integrand: (w: readonly number[]) => number, dimension: number): void {
  SHIFT_SETS.forEach((set, at) => {
    const added = Array.from({ length: range.to - range.from }, (_, offset) => integrand(latticePoint(range.from + offset, set, dimension)));
    sums[at] = (sums[at] ?? 0) + added.reduce((total, value) => total + value, 0);
  });
}

/** The shifts' mean and its error estimate. */
function estimateOf(sums: readonly number[], points: number): { mean: number; error: number } {
  const means = sums.map((sum) => sum / points);
  const mean = means.reduce((total, value) => total + value, 0) / SHIFTS;
  const variance = means.reduce((total, value) => total + (value - mean) ** 2, 0) / (SHIFTS - 1);
  return { mean, error: (ERROR_FACTOR * Math.sqrt(variance)) / Math.sqrt(SHIFTS) };
}

/** The most points per shift for this many variables: the budget's share, a power of two. */
const mostPoints = (dimension: number): number => Math.max(FIRST_POINTS, 2 ** Math.floor(Math.log2(POINT_VARIABLE_BUDGET / dimension)));

/** The mean of `integrand` over [0, 1]^dimension, 1 ≤ dimension ≤ LATTICE_DIMENSION_CAP: the estimate at the first
 *  doubling whose error estimate meets LATTICE_TOLERANCE, or at the last the budget allows. */
export function latticeMean(integrand: (w: readonly number[]) => number, dimension: number): number {
  const sums = Array.from({ length: SHIFTS }, () => 0);
  const state = { points: 0, target: FIRST_POINTS, mean: 0 };
  const most = mostPoints(dimension);
  while (state.points < most) {
    extendSums(sums, { from: state.points + 1, to: state.target + 1 }, integrand, dimension);
    state.points = state.target;
    const estimate = estimateOf(sums, state.points);
    state.mean = estimate.mean;
    if (estimate.error <= LATTICE_TOLERANCE) break;
    state.target *= 2;
  }
  return state.mean;
}
