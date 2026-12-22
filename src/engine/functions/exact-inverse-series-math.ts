/**
 * The coefficients past the start of an inverse function f whose derivative is a′·g(a), g = (±a² ± 1)^r with r = −1/2
 * or −1, worked exactly from the doubles given. g's coefficients are a power's, g_m = g_0·N_m/(m!·R_0^m) over the
 * radicand R = ±a² ± 1, so f_k = g_0·S_k/(k!·R_0^(k−1)) with S_k = Σ_j a′_j·N_{k−1−j}·((k−1)!/(k−1−j)!)·R_0^j, a
 * whole number times a power of two; f_k is rounded once, as the root of its exact square where r = −1/2. Pure.
 */

import {
  dyadicOf,
  factorialsUpTo,
  nearest,
  nearestSignedRoot,
  numeratorsOf,
  ONE,
  plus,
  powersOf,
  times,
  whole,
  ZERO,
  type Dyadic,
} from "./exact-power-series-math";

/** f′ = a′·(squareSign·a² + oneSign)^(−1/2) where root, else a′/(squareSign·a² + oneSign); negated for ACOS. */
export interface InverseShape {
  readonly squareSign: 1 | -1;
  readonly oneSign: 1 | -1;
  readonly root: boolean;
  readonly negated: boolean;
}

const HALF: Dyadic = { integer: 1n, power: -1 };
const negated = (value: Dyadic): Dyadic => ({ integer: -value.integer, power: value.power });
const at = (series: readonly Dyadic[], k: number): Dyadic => series[k] ?? ZERO;

/** Σ_{i+j=k} a_i·a_j for each k below the length. */
const squared = (terms: readonly Dyadic[]): Dyadic[] =>
  terms.map((_, k) => Array.from({ length: k + 1 }, (_unused, i) => times(at(terms, i), at(terms, k - i))).reduce(plus, ZERO));

function radicandOf(terms: readonly Dyadic[], shape: InverseShape): Dyadic[] {
  const signedSquare = squared(terms).map((term) => times(term, whole(shape.squareSign)));
  return signedSquare.map((term, k) => (k === 0 ? plus(term, whole(shape.oneSign)) : term));
}

/** S_k for k = 1 … length − 1. */
function sumsOf(terms: readonly Dyadic[], numerators: readonly Dyadic[], factorials: readonly bigint[], radicandPowers: readonly Dyadic[]): Dyadic[] {
  const slope = (j: number): Dyadic => times(whole(j + 1), at(terms, j + 1));
  const sumAt = (k: number): Dyadic =>
    Array.from({ length: k }, (_, j) => j).reduce((total, j) => {
      const falling = whole((factorials[k - 1] ?? 1n) / (factorials[k - 1 - j] ?? 1n));
      return plus(total, times(times(slope(j), at(numerators, k - 1 - j)), times(falling, radicandPowers[j] ?? ONE)));
    }, ZERO);
  return Array.from({ length: terms.length - 1 }, (_, i) => sumAt(i + 1));
}

/** f_1 … f_(length−1), or null where the radicand's start is 0, or not positive for a root. Every a_k finite. */
export function exactInverseTail(a: readonly number[], shape: InverseShape): number[] | null {
  const terms = a.map(dyadicOf);
  const radicand = radicandOf(terms, shape);
  const start = at(radicand, 0);
  if (start.integer === 0n || (shape.root && start.integer < 0n)) return null;
  const factorials = factorialsUpTo(a.length + 1);
  const radicandPowers = powersOf(start, a.length);
  const exponent = shape.root ? negated(HALF) : whole(-1);
  const numerators = numeratorsOf(radicand, exponent, factorials, radicandPowers);
  const tail = sumsOf(terms, numerators, factorials, radicandPowers).map((sum, i) => {
    const k = i + 1;
    const denominator = times(whole(factorials[k] ?? 1n), radicandPowers[k - 1] ?? ONE);
    if (!shape.root) return nearest(sum, times(denominator, start));
    return nearestSignedRoot(sum, { numerator: ONE, denominator: times(times(denominator, denominator), start) });
  });
  return shape.negated ? tail.map((value) => -value) : tail;
}
