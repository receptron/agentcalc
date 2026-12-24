/**
 * POLYFACTOR's rule: a polynomial with integer coefficients (lowest degree first) as its content times
 * irreducible primitive factors over the integers, each with its multiplicity, as sympy's factor_list. The
 * square-free parts come from Yun's algorithm (Yun 1976); each is factored by Zassenhaus's method
 * (Zassenhaus 1969; Knuth, TAOCP vol. 2, §4.6.2): Berlekamp's factorization mod a prime p that keeps it
 * square-free, Hensel's lifting of that factorization mod p^k past twice Mignotte's bound on a factor's
 * coefficients (Mignotte 1974), and a search over subsets of the lifted factors for true divisors. Pure.
 */

import {
  addMod,
  berlekampFactors,
  bezoutMod,
  derivativeMod,
  divideMod,
  fromCoefficients,
  gcdMod,
  monicMod,
  multiplyMod,
  type ModularPolynomial,
} from "./modular-polynomial-math";
import type { Fraction } from "./rational-math";
import { bigGcd } from "./integer-remainder-sequence-math";
import { fraction, polyDerivative, polyDivide, polyGcd, polySubtract, type RationalPolynomial } from "./rational-polynomial-math";

export type IntegerPolynomial = bigint[];

export interface IntegerFactor {
  factor: IntegerPolynomial;
  multiplicity: number;
}

// The odd primes tried for Zassenhaus's method, below 2^15 so that a product of two residues stays exact in a double,
// and how many suitable ones are compared for the fewest factors.
const PRIME_LIMIT = 2 ** 15;
const PRIMES_COMPARED = 5;

/** The odd primes below `limit`, by Eratosthenes' sieve. */
function oddPrimesBelow(limit: number): number[] {
  const composite = Array.from({ length: limit }, () => false);
  return Array.from({ length: limit }, (_, n) => n).filter((n) => {
    if (n < 3 || n % 2 === 0 || composite[n]) return false;
    Array.from({ length: Math.max(0, Math.ceil((limit - n * n) / n)) }, (_, k) => n * n + k * n).forEach((multiple) => {
      composite[multiple] = true;
    });
    return true;
  });
}

const PRIMES = oddPrimesBelow(PRIME_LIMIT);
// Past this many subsets the search gives up, so a sheet always finishes.
const MAX_SUBSETS = 200_000;

const abs = (a: bigint): bigint => (a < 0n ? -a : a);

export function trimInteger(f: readonly bigint[]): IntegerPolynomial {
  const last = f.findLastIndex((c) => c !== 0n);
  return f.slice(0, last + 1);
}

export const contentOf = (f: readonly bigint[]): bigint => f.reduce((g, c) => bigGcd(g, c), 0n);

/** f divided by its content, with a positive leading coefficient. */
export function primitivePart(f: readonly bigint[]): IntegerPolynomial {
  const content = contentOf(f);
  const sign = (f.at(-1) ?? 0n) < 0n ? -1n : 1n;
  return content === 0n ? [] : f.map((c) => (sign * c) / content);
}

function multiplyInteger(a: readonly bigint[], b: readonly bigint[]): IntegerPolynomial {
  if (a.length === 0 || b.length === 0) return [];
  const product = Array.from({ length: a.length + b.length - 1 }, () => 0n);
  a.forEach((x, i) => b.forEach((y, j) => (product[i + j] = (product[i + j] ?? 0n) + x * y)));
  return trimInteger(product);
}

/** a / b when b divides a over the integers, else null. */
export function divideExactly(a: readonly bigint[], b: readonly bigint[]): IntegerPolynomial | null {
  const remainder = [...a];
  const lead = b.at(-1) ?? 1n;
  const quotient = Array.from({ length: Math.max(a.length - b.length + 1, 0) }, () => 0n);
  for (let shift = a.length - b.length; shift >= 0; shift -= 1) {
    const top = remainder[shift + b.length - 1] ?? 0n;
    if (top % lead !== 0n) return null;
    const factor = top / lead;
    quotient[shift] = factor;
    b.forEach((c, k) => (remainder[shift + k] = (remainder[shift + k] ?? 0n) - factor * c));
  }
  return remainder.every((c) => c === 0n) ? trimInteger(quotient) : null;
}

/** p as c times a primitive integer polynomial with a positive leading coefficient (c = 0 for the zero polynomial). */
export function rationalContent(p: RationalPolynomial): { content: Fraction; primitive: IntegerPolynomial } {
  const common = p.reduce((l, q) => (l / bigGcd(l, q.denominator)) * q.denominator, 1n);
  const integers = p.map((q) => (q.numerator * common) / q.denominator);
  const divisor = contentOf(integers) * ((integers.at(-1) ?? 1n) < 0n ? -1n : 1n);
  return divisor === 0n ? { content: fraction(0n), primitive: [] } : { content: fraction(divisor, common), primitive: integers.map((c) => c / divisor) };
}

const isIntegral = (p: RationalPolynomial): boolean => p.every((q) => q.denominator === 1n);

/** The gcd as sympy's gcd answers it: over the integers when every coefficient of both is whole (the
 *  contents' gcd times the primitive gcd, leading coefficient positive), else monic over the rationals. */
export function polynomialGcd(a: RationalPolynomial, b: RationalPolynomial): Fraction[] {
  const monicGcd = polyGcd(a, b);
  if (monicGcd.length === 0 || !isIntegral(a) || !isIntegral(b)) return monicGcd;
  const content = bigGcd(contentOf(a.map((q) => q.numerator)), contentOf(b.map((q) => q.numerator)));
  return rationalContent(monicGcd).primitive.map((c) => fraction(c * content));
}

const primitiveOfRational = (p: RationalPolynomial): IntegerPolynomial => rationalContent(p).primitive;

const asRational = (f: readonly bigint[]): RationalPolynomial => f.map((c) => fraction(c));

/** Yun's square-free decomposition: the a_i with f = c·Π a_iⁱ, each primitive, for a primitive f of degree ≥ 1. */
function squareFreeParts(f: IntegerPolynomial): IntegerFactor[] {
  const rational = asRational(f);
  const derivative = polyDerivative(rational);
  const common = polyGcd(rational, derivative);
  const b = polyDivide(rational, common).quotient;
  const state = { b, d: polySubtract(polyDivide(derivative, common).quotient, polyDerivative(b)), multiplicity: 1 };
  const parts: IntegerFactor[] = [];
  while (state.b.length > 1) {
    const a = polyGcd(state.b, state.d);
    if (a.length > 1) parts.push({ factor: primitiveOfRational(a), multiplicity: state.multiplicity });
    const next = polyDivide(state.b, a).quotient;
    state.d = polySubtract(polyDivide(state.d, a).quotient, polyDerivative(next));
    state.b = next;
    state.multiplicity += 1;
  }
  return parts;
}

/** The primes, up to PRIMES_COMPARED of them, that keep f square-free and its degree mod p, with f's factors there. */
function modularFactorings(f: IntegerPolynomial): { p: number; factors: ModularPolynomial[] }[] {
  const squareFree: { p: number; image: ModularPolynomial }[] = [];
  for (const p of PRIMES) {
    if (squareFree.length >= PRIMES_COMPARED) break;
    if ((f.at(-1) ?? 0n) % BigInt(p) === 0n) continue;
    const image = monicMod(fromCoefficients(f, p), p);
    if (gcdMod(image, derivativeMod(image, p), p).length === 1) squareFree.push({ p, image });
  }
  return squareFree.map(({ p, image }) => ({ p, factors: berlekampFactors(image, p) }));
}

/** The symmetric residue of c mod m, in (−m/2, m/2]. */
const symmetric = (c: bigint, m: bigint): bigint => {
  const r = ((c % m) + m) % m;
  return r > m / 2n ? r - m : r;
};

const toBig = (f: readonly number[]): IntegerPolynomial => f.map((c) => BigInt(c));

/** Hensel's step: f ≡ g·h (mod p), h monic, lifted to f ≡ g·h (mod m) with m = p^k ≥ bound. */
function henselLift(
  f: IntegerPolynomial,
  g: ModularPolynomial,
  h: ModularPolynomial,
  p: number,
  bound: bigint,
): { g: IntegerPolynomial; h: IntegerPolynomial; modulus: bigint } {
  const { s, t } = bezoutMod(g, h, p);
  const big = BigInt(p);
  const state = { g: toBig(g), h: toBig(h), m: big };
  const lead = f.at(-1) ?? 1n;
  state.g[state.g.length - 1] = lead;
  while (state.m < bound) {
    const product = multiplyInteger(state.g, state.h);
    const error = Array.from({ length: f.length }, (_, k) => ((f[k] ?? 0n) - (product[k] ?? 0n)) / state.m);
    const errorMod = error.map((c) => Number(((c % big) + big) % big));
    const { quotient, remainder } = divideMod(multiplyMod(s, errorMod, p), h, p);
    const deltaG = addMod(multiplyMod(t, errorMod, p), multiplyMod(quotient, g, p), p);
    state.g = trimInteger(Array.from({ length: Math.max(state.g.length, deltaG.length) }, (_, k) => (state.g[k] ?? 0n) + state.m * BigInt(deltaG[k] ?? 0)));
    state.h = trimInteger(
      Array.from({ length: Math.max(state.h.length, remainder.length) }, (_, k) => (state.h[k] ?? 0n) + state.m * BigInt(remainder[k] ?? 0)),
    );
    state.m *= big;
  }
  return { g: state.g.map((c) => symmetric(c, state.m)), h: state.h.map((c) => symmetric(c, state.m)), modulus: state.m };
}

/** f's monic factors mod p lifted past `bound`, one at a time against the product of the rest. */
function liftAll(f: IntegerPolynomial, factors: ModularPolynomial[], p: number, bound: bigint): { lifted: IntegerPolynomial[]; modulus: bigint } {
  const big = BigInt(p);
  const lead = Number((((f.at(-1) ?? 1n) % big) + big) % big);
  const state: { target: IntegerPolynomial; lifted: IntegerPolynomial[]; modulus: bigint } = { target: f, lifted: [], modulus: big };
  factors.slice(0, -1).forEach((h, index) => {
    const rest = factors.slice(index + 1).reduce<ModularPolynomial>((product, u) => multiplyMod(product, u, p), [lead]);
    const lifted = henselLift(state.target, rest, h, p, bound);
    state.lifted.push(lifted.h);
    [state.target, state.modulus] = [lifted.g, lifted.modulus];
  });
  return { lifted: [...state.lifted, monicLifted(state.target, state.modulus)], modulus: state.modulus };
}

/** g made monic mod m (its leading coefficient inverted mod m). */
function monicLifted(g: IntegerPolynomial, m: bigint): IntegerPolynomial {
  const inverse = bigInverse(g.at(-1) ?? 1n, m);
  return g.map((c) => symmetric(c * inverse, m));
}

function bigInverse(a: bigint, m: bigint): bigint {
  const state = { r0: ((a % m) + m) % m, r1: m, s0: 1n, s1: 0n };
  while (state.r1 !== 0n) {
    const quotient = state.r0 / state.r1;
    [state.r0, state.r1] = [state.r1, state.r0 - quotient * state.r1];
    [state.s0, state.s1] = [state.s1, state.s0 - quotient * state.s1];
  }
  return ((state.s0 % m) + m) % m;
}

/** Twice Mignotte's bound on lc(f)·h for a factor h of f: 2·|lc|·2ⁿ·‖f‖₂, rounded up. */
function liftingBound(f: IntegerPolynomial): bigint {
  const squares = f.reduce((sum, c) => sum + c * c, 0n);
  const norm = bigSquareRootCeiling(squares);
  return 2n * abs(f.at(-1) ?? 1n) * (1n << BigInt(f.length - 1)) * norm + 1n;
}

/** ⌈√n⌉ in BigInt alone: Newton's step from 2^⌈bits/2⌉, which is at least √n, so it falls to ⌊√n⌋. */
function bigSquareRootCeiling(n: bigint): bigint {
  if (n < 2n) return n;
  const state = { x: 1n << BigInt(Math.ceil(n.toString(2).length / 2)) };
  while (state.x * state.x > n) state.x = (state.x + n / state.x) / 2n;
  return state.x * state.x === n ? state.x : state.x + 1n;
}

/** Each subset of `size` indices of 0 … count − 1, in order, until `visit` answers true or the budget runs out. */
function someSubset(count: number, size: number, budget: { left: number }, visit: (subset: number[]) => boolean): number[] | null {
  const subset = Array.from({ length: size }, (_, k) => k);
  for (;;) {
    budget.left -= 1;
    if (budget.left < 0) return null;
    if (visit(subset)) return subset;
    const moving = subset.findLastIndex((value, k) => value < count - size + k);
    if (moving < 0) return null;
    subset[moving] = (subset[moving] ?? 0) + 1;
    subset.forEach((_, k) => {
      if (k > moving) subset[k] = (subset[moving] ?? 0) + k - moving;
    });
  }
}

/** The true factors of f among products of the lifted factors; null when the search runs past MAX_SUBSETS. */
function recombine(f: IntegerPolynomial, lifted: IntegerPolynomial[], modulus: bigint): IntegerPolynomial[] | null {
  const state: { rest: IntegerPolynomial; remaining: IntegerPolynomial[]; found: IntegerPolynomial[]; size: number } = {
    rest: f,
    remaining: lifted,
    found: [],
    size: 1,
  };
  const budget = { left: MAX_SUBSETS };
  while (2 * state.size <= state.remaining.length) {
    const hit: Record<"candidate" | "quotient", IntegerPolynomial> = { candidate: [], quotient: [] };
    const subset = someSubset(state.remaining.length, state.size, budget, (indices) => {
      const lead = state.rest.at(-1) ?? 1n;
      const product = indices.reduce<IntegerPolynomial>((acc, i) => multiplyInteger(acc, state.remaining[i] ?? [1n]).map((c) => symmetric(c, modulus)), [lead]);
      const candidate = primitivePart(product);
      const quotient = divideExactly(state.rest, candidate);
      if (quotient === null) return false;
      [hit.candidate, hit.quotient] = [candidate, quotient];
      return true;
    });
    if (budget.left < 0) return null;
    if (subset === null) {
      state.size += 1;
      continue;
    }
    state.found.push(hit.candidate);
    state.rest = hit.quotient;
    state.remaining = state.remaining.filter((_, i) => !subset.includes(i));
  }
  return [...state.found, state.rest];
}

/** The irreducible factors of a square-free primitive f of degree ≥ 1; null when the search gives up. */
function zassenhaus(f: IntegerPolynomial): IntegerPolynomial[] | null {
  if (f.length <= 2) return [f];
  const options = modularFactorings(f);
  const best = options.reduce<(typeof options)[number] | undefined>(
    (chosen, option) => (chosen === undefined || option.factors.length < chosen.factors.length ? option : chosen),
    undefined,
  );
  if (best === undefined) return null;
  if (best.factors.length === 1) return [f];
  const { lifted, modulus } = liftAll(f, best.factors, best.p, liftingBound(f));
  return recombine(f, lifted, modulus);
}

/** Order: by degree, then by the coefficients from the constant term. */
function byDegreeThenCoefficients(a: IntegerFactor, b: IntegerFactor): number {
  if (a.factor.length !== b.factor.length) return a.factor.length - b.factor.length;
  const differing = a.factor.findIndex((c, k) => c !== b.factor[k]);
  if (differing < 0) return a.multiplicity - b.multiplicity;
  return (a.factor[differing] ?? 0n) < (b.factor[differing] ?? 0n) ? -1 : 1;
}

/** The irreducible factors with multiplicities of a primitive f with a positive leading coefficient; null when the search gives up. */
export function factorPrimitive(f: IntegerPolynomial): IntegerFactor[] | null {
  if (f.length <= 1) return [];
  const parts = squareFreeParts(f);
  const factored = parts.map(({ factor, multiplicity }) => ({ factors: zassenhaus(factor), multiplicity }));
  if (factored.some(({ factors }) => factors === null)) return null;
  return factored
    .flatMap(({ factors, multiplicity }) => (factors ?? []).map((factor) => ({ factor: primitivePart(factor), multiplicity })))
    .toSorted(byDegreeThenCoefficients);
}
