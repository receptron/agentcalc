/**
 * Pure rules for Jacobi symbols, least primitive roots and simultaneous congruences, matching
 * SymPy's jacobi_symbol, primitive_root and ntheory.modular.crt with solutions reduced modulo the lcm.
 */

import { factorInteger, greatestCommonDivisor, modularInverse, powerMod } from "./number-theory-math";

// Solutions are nonnegative. Keep a missing solution distinct from a work limit (null).
export const NO_SOLUTION = -1n;
const FOUR = 4n;
const EIGHT = 8n;
const THREE = 3n;
const FIVE = 5n;

/** The least nonnegative residue modulo a positive n. */
export const residue = (m: bigint, n: bigint): bigint => ((m % n) + n) % n;

/** The Jacobi symbol (m/n), or null unless n is odd and positive. */
export function jacobiSymbol(m: bigint, n: bigint): bigint | null {
  if (n < 1n || n % 2n === 0n) return null;
  const state = { a: residue(m, n), n, sign: 1n };
  while (state.a !== 0n) {
    while (state.a % 2n === 0n) {
      if (state.n % EIGHT === THREE || state.n % EIGHT === FIVE) state.sign = -state.sign;
      state.a /= 2n;
    }
    if (state.a % FOUR === THREE && state.n % FOUR === THREE) state.sign = -state.sign;
    [state.a, state.n] = [state.n % state.a, state.a];
  }
  return state.n === 1n ? state.sign : 0n;
}

/** The smallest generator modulo n, NO_SOLUTION for noncyclic units, null past the factoring budget. */
export function primitiveRoot(n: bigint): bigint | null {
  if (n < 2n) return null;
  if (n === 2n || n === FOUR) return n - 1n;
  if (n % FOUR === 0n) return NO_SOLUTION;
  const odd = n % 2n === 0n ? n / 2n : n;
  const factors = factorInteger(odd);
  if (!factors) return null;
  const [prime] = factors[0] ?? [];
  if (!prime || factors.length !== 1) return NO_SOLUTION;
  const phi = odd - odd / prime;
  const powers = factorInteger(phi)?.map(([p]) => phi / p);
  if (!powers) return null;
  const state = { candidate: 2n };
  while (state.candidate < n) {
    const g = state.candidate++;
    if (greatestCommonDivisor(g, n) === 1n && powers.every((e) => powerMod(g, e, n) !== 1n)) return g;
  }
  return NO_SOLUTION;
}

/** The least common solution of congruences with positive moduli, or NO_SOLUTION if inconsistent. */
export function chineseRemainder(remainders: bigint[], moduli: bigint[]): bigint {
  const state = { x: 0n, period: 1n };
  const consistent = moduli.every((m, i) => {
    const delta = (remainders[i] ?? 0n) - state.x;
    const gcd = greatestCommonDivisor(state.period, m);
    if (delta % gcd !== 0n) return false;
    // After dividing out the gcd, the reduced period is invertible.
    const reduced = m / gcd;
    const inverse = modularInverse(state.period / gcd, reduced);
    if (inverse === null) return false;
    state.x += state.period * residue((delta / gcd) * inverse, reduced);
    state.period *= reduced;
    return true;
  });
  return consistent ? state.x : NO_SOLUTION;
}
