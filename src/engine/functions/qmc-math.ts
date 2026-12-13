/**
 * Low-discrepancy and stratified point sets, as scipy.stats.qmc makes them unscrambled: Sobol's points
 * (`Sobol(d, scramble=False).random(n)`, Gray-code order from the origin, direction numbers built from
 * Joe and Kuo's table as scipy's `_initialize_v` builds them), Halton's (`Halton(d, scramble=False)`,
 * the van der Corput sequence in each of the first d primes) and a Latin hypercube on numpy's legacy
 * RandomState.
 */

import { randomState } from "./numpy-legacy-draws-math";
import { permutation } from "./sample-math";
import { SOBOL_INITIAL, SOBOL_POLYNOMIALS } from "./sobol-directions";

/** scipy's default Sobol precision: points are whole numbers of 2^-30. */
const SOBOL_BITS = 30;
const SOBOL_SCALE = 2 ** -SOBOL_BITS;
export const SOBOL_DIMENSIONS = SOBOL_POLYNOMIALS.length;

/** One dimension's direction numbers before scaling: the initial ones, then the polynomial's recurrence. */
function directionRow(polynomial: number, initial: readonly number[]): number[] {
  const degree = Math.floor(Math.log2(polynomial));
  if (degree === 0) return Array.from({ length: SOBOL_BITS }, () => 1);
  const row = initial.slice(0, degree);
  const taps = Array.from({ length: degree }, (_, k) => (polynomial >> (degree - 1 - k)) & 1);
  Array.from({ length: SOBOL_BITS - degree }, (_, at) => at + degree).forEach((j) => {
    const mixed = taps.reduce((value, tap, k) => (tap ? value ^ ((row[j - k - 1] ?? 0) << (k + 1)) : value), row[j - degree] ?? 0);
    row.push(mixed);
  });
  return row;
}

/** Every dimension's direction numbers, each shifted to its bit, as scipy's `_sv`. */
export const sobolDirections = (dimensions: number): number[][] =>
  Array.from({ length: dimensions }, (_, d) =>
    directionRow(SOBOL_POLYNOMIALS[d] ?? 1, SOBOL_INITIAL[d] ?? []).map((value, j) => value * 2 ** (SOBOL_BITS - 1 - j)),
  );

/** The 0-based place of the lowest zero bit. */
const lowestZeroBit = (index: number): number => Math.log2(~index & (index + 1));

/** The first `count` Sobol points in `dimensions`, from the origin in Gray-code order. */
export function sobolPoints(dimensions: number, count: number): number[][] {
  const directions = sobolDirections(dimensions);
  const state = Array.from({ length: dimensions }, () => 0);
  return Array.from({ length: count }, (_, k) => {
    if (k > 0) {
      const bit = lowestZeroBit(k - 1);
      directions.forEach((row, d) => (state[d] = ((state[d] ?? 0) ^ (row[bit] ?? 0)) >>> 0));
    }
    return state.map((value) => value * SOBOL_SCALE);
  });
}

/** The first `count` primes. */
function firstPrimes(count: number): number[] {
  const primes: number[] = [];
  for (let candidate = 2; primes.length < count; candidate += 1) {
    if (primes.every((prime) => prime * prime > candidate || candidate % prime !== 0)) primes.push(candidate);
  }
  return primes;
}

/** The van der Corput number of `index` in `base`: its digits mirrored past the point, summed as scipy sums them. */
function vanDerCorput(index: number, base: number): number {
  const state = { quotient: index, weight: 1 / base, total: 0 };
  while (state.quotient > 0) {
    state.total += (state.quotient % base) * state.weight;
    state.weight /= base;
    state.quotient = Math.floor(state.quotient / base);
  }
  return state.total;
}

/** The first `count` Halton points in `dimensions`. */
export function haltonPoints(dimensions: number, count: number): number[][] {
  const bases = firstPrimes(dimensions);
  return Array.from({ length: count }, (_, index) => bases.map((base) => vanDerCorput(index, base)));
}

/** A Latin hypercube from `RandomState(seed)`: the jitter `random_sample((n, d))` first, then one
 *  `permutation(n)` per dimension; point i in dimension j is (permutation_j[i] + jitter[i][j]) / n. */
export function latinHypercube(dimensions: number, count: number, seed: number): number[][] {
  const stream = randomState(seed);
  const jitter = Array.from({ length: count }, () => Array.from({ length: dimensions }, () => stream.double()));
  const orders = Array.from({ length: dimensions }, () => permutation(count, stream.word));
  return jitter.map((row, i) => row.map((u, j) => ((orders[j]?.[i] ?? 0) + u) / count));
}
