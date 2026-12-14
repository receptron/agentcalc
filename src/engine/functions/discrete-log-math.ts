/**
 * Pure DISCRETELOG rule for the least nonnegative exponent, matching SymPy's ntheory.discrete_log
 * and accepting valid powers of nonunit bases that SymPy 1.14.0 can miss.
 */

import { factorInteger, greatestCommonDivisor, modularInverse, powerMod, totient } from "./number-theory-math";
import { chineseRemainder, NO_SOLUTION, residue } from "./congruences-math";

const MAX_BABY_STEPS = 100_000;

function multiplicativeOrder(b: bigint, n: bigint): bigint | null {
  const phi = totient(n);
  if (phi === null) return null;
  const factors = factorInteger(phi);
  if (!factors) return null;
  const state = { order: phi };
  factors.forEach(([p]) => {
    while (state.order % p === 0n && powerMod(b, state.order / p, n) === 1n) state.order /= p;
  });
  return state.order;
}

function digitSolver(generator: bigint, prime: bigint, n: bigint): ((target: bigint) => bigint) | null {
  if (prime > BigInt(MAX_BABY_STEPS) ** 2n) return null;
  const width = Math.ceil(Math.sqrt(Number(prime)));
  const babies = new Map<bigint, bigint>();
  const indices = Array.from({ length: width }, (_, i) => i);
  const stride = indices.reduce((value, j) => {
    babies.set(value, BigInt(j));
    return (value * generator) % n;
  }, 1n);
  const step = modularInverse(stride, n);
  if (step === null) return null;
  return (target: bigint): bigint => {
    const state = { value: target };
    const i = indices.find(() => {
      if (babies.has(state.value)) return true;
      state.value = (state.value * step) % n;
      return false;
    });
    return i === undefined ? NO_SOLUTION : BigInt(i * width) + (babies.get(state.value) ?? 0n);
  };
}

interface LogProblem {
  a: bigint;
  b: bigint;
  n: bigint;
  order: bigint;
  inverse: bigint;
}

// Raising the residual to order/p^(i+1) isolates digit i in the same order-p subgroup each time.
function primePowerLog({ a, b, n, order, inverse }: LogProblem, p: bigint, exponent: number): bigint | null {
  const solve = digitSolver(powerMod(b, order / p, n), p, n);
  if (!solve) return null;
  const state = { x: 0n, place: 1n };
  const solved = Array.from({ length: exponent }).every(() => {
    const remaining = (a * powerMod(inverse, state.x, n)) % n;
    const digit = solve(powerMod(remaining, order / (state.place * p), n));
    if (digit === NO_SOLUTION) return false;
    state.x += state.place * digit;
    state.place *= p;
    return true;
  });
  return solved ? state.x : NO_SOLUTION;
}

function unitLog(a: bigint, b: bigint, n: bigint): bigint | null {
  if (greatestCommonDivisor(a, n) !== 1n) return NO_SOLUTION;
  const order = multiplicativeOrder(b, n);
  if (order === null) return null;
  if (powerMod(a, order, n) !== 1n) return NO_SOLUTION;
  const factors = factorInteger(order);
  const inverse = modularInverse(b, n);
  if (!factors || inverse === null) return null;
  const remainders: bigint[] = [];
  const moduli: bigint[] = [];
  const failure = factors.reduce<bigint | null | undefined>((failed, [p, e]) => {
    if (failed !== undefined) return failed;
    const log = primePowerLog({ a, b, n, order, inverse }, p, e);
    if (log === null || log === NO_SOLUTION) return log;
    remainders.push(log);
    moduli.push(p ** BigInt(e));
    return undefined;
  }, undefined);
  if (failure !== undefined) return failure;
  const x = chineseRemainder(remainders, moduli);
  return powerMod(b, x, n) === a ? x : NO_SOLUTION;
}

/** The least x ≥ 0 with b^x ≡ a modulo n, NO_SOLUTION if absent, null for invalid n or excessive work. */
export function discreteLog(a: bigint, b: bigint, n: bigint): bigint | null {
  if (n < 1n) return null;
  const base = residue(b, n);
  const state = { target: residue(a, n), modulus: n, offset: 0n };
  // Test each shorter exponent before cancelling a nonunit factor of base.
  while (state.modulus > 1n && state.target !== 1n) {
    if (state.target === base % state.modulus) return state.offset + 1n;
    const gcd = greatestCommonDivisor(base, state.modulus);
    if (gcd === 1n) {
      const x = unitLog(state.target, base, state.modulus);
      return x === null || x === NO_SOLUTION ? x : state.offset + x;
    }
    if (state.target % gcd !== 0n) return NO_SOLUTION;
    state.modulus /= gcd;
    const inverse = modularInverse(base / gcd, state.modulus);
    if (inverse === null) return NO_SOLUTION;
    state.target = ((state.target / gcd) * inverse) % state.modulus;
    state.offset++;
  }
  return state.offset;
}
