/**
 * Euclid's remainder sequence for polynomials with integer coefficients (lowest degree first), worked over the integers
 * so that no fraction is formed: pseudo-division, and the subresultant sequence for the gcd and, with its cofactors,
 * for the extended gcd (Knuth, TAOCP vol. 2, §4.6.1; Brown and Traub 1971). Each remainder
 * is a nonzero multiple of the one Euclid's algorithm over the rationals forms, so the gcd and the cofactors, once made
 * monic, are the same. Pure.
 */

import { integersProvedCoprime } from "./modular-polynomial-math";

export type IntegerPolynomial = readonly bigint[];

const trimmed = (p: readonly bigint[]): bigint[] => p.slice(0, p.findLastIndex((c) => c !== 0n) + 1);
const lead = (p: IntegerPolynomial): bigint => p.at(-1) ?? 0n;

/** The non-negative greatest common divisor. */
export const bigGcd = (a: bigint, b: bigint): bigint => {
  const state = { a: a < 0n ? -a : a, b: b < 0n ? -b : b };
  while (state.b !== 0n) [state.a, state.b] = [state.b, state.a % state.b];
  return state.a;
};

/** p over the gcd of its coefficients, taken from `seed` on. */
export function withoutContent(p: IntegerPolynomial, seed = 0n): bigint[] {
  const content = p.reduce((divisor, c) => bigGcd(divisor, c), seed) || 1n;
  return p.map((c) => c / content);
}

/** The dividend's coefficients, each multiplied by its missing powers of lc(b) only when a step reads or changes it:
 *  scaling every coefficient at every step would make a long dividend over a short divisor quadratic. */
interface LazyRest {
  values: bigint[];
  scaledAt: number[];
  scalings: number;
}

const lazyRest = (a: IntegerPolynomial): LazyRest => ({ values: [...a], scaledAt: a.map(() => 0), scalings: 0 });

/** The coefficient at `place` with every scaling so far applied. */
function caughtUp(rest: LazyRest, place: number, leading: bigint): bigint {
  const behind = rest.scalings - (rest.scaledAt[place] ?? 0);
  if (behind > 0) rest.values[place] = (rest.values[place] ?? 0n) * leading ** BigInt(behind);
  rest.scaledAt[place] = rest.scalings;
  return rest.values[place] ?? 0n;
}

/** Takes x^shift·b out of the rest's leading coefficient, first scaling the rest by lc(b) where `scales` says so
 *  (else the coefficient is a multiple of lc(b)); answers that coefficient. */
function divisionStep(rest: LazyRest, shift: number, b: IntegerPolynomial, scales: (factor: bigint) => boolean): bigint {
  const leading = lead(b);
  const factor = caughtUp(rest, shift + b.length - 1, leading);
  const scaled = scales(factor);
  const [multiplier, taken] = scaled ? [leading, factor] : [1n, factor / leading];
  b.forEach((c, k) => (rest.values[shift + k] = caughtUp(rest, shift + k, leading) * multiplier - taken * c));
  if (scaled) b.forEach((_, k) => (rest.scaledAt[shift + k] = rest.scalings + 1));
  rest.scalings += scaled ? 1 : 0;
  return factor;
}

const stepsOf = (a: IntegerPolynomial, b: IntegerPolynomial): number[] => Array.from({ length: Math.max(0, a.length - b.length + 1) }, (_, step) => step);
const remainderOf = (rest: LazyRest, b: IntegerPolynomial): bigint[] => trimmed(b.slice(1).map((_, place) => caughtUp(rest, place, lead(b))));

/** q and r with lc(b)^(deg a − deg b + 1)·a = q·b + r and deg r < deg b, for b ≠ 0 and deg a ≥ deg b. */
export function pseudoDivision(a: IntegerPolynomial, b: IntegerPolynomial): { quotient: bigint[]; remainder: bigint[] } {
  const [steps, rest] = [stepsOf(a, b), lazyRest(a)];
  const quotient = steps.map(() => 0n);
  steps.forEach((step) => {
    const shift = steps.length - 1 - step;
    quotient[shift] = divisionStep(rest, shift, b, () => true) * lead(b) ** BigInt(shift);
  });
  return { quotient: trimmed(quotient), remainder: remainderOf(rest, b) };
}

/** r with lc(b)^e·a = q·b + r and deg r < deg b for some e: a step scales only where lc(b) does not divide the
 *  coefficient it takes out, so a quotient in whole numbers costs no growth. For a gcd, where any multiple serves. */
export function reducedRemainder(a: IntegerPolynomial, b: IntegerPolynomial): bigint[] {
  const [steps, rest, leading] = [stepsOf(a, b), lazyRest(a), lead(b)];
  steps.forEach((step) => divisionStep(rest, steps.length - 1 - step, b, (factor) => factor % leading !== 0n));
  return remainderOf(rest, b);
}

/** The remainder of a by b when lc(b) divides every coefficient a step takes out, so no step scales; else null. */
function exactRemainder(a: IntegerPolynomial, b: IntegerPolynomial): bigint[] | null {
  const [steps, rest, leading] = [stepsOf(a, b), lazyRest(a), lead(b)];
  const divides = steps.every((step) => {
    const shift = steps.length - 1 - step;
    if (caughtUp(rest, shift + b.length - 1, leading) % leading !== 0n) return false;
    divisionStep(rest, shift, b, () => false);
    return true;
  });
  return divides ? remainderOf(rest, b) : null;
}

/** The longest drop in degree the gcd's subresultant sequence takes: past it pseudo-division raises lc(b) to a high
 *  power, where a reduced remainder costs nothing if lc(b) divides each coefficient taken out. */
const LONGEST_SUBRESULTANT_DROP = 1;

/** A primitive multiple of gcd(a, b): the subresultant sequence without cofactors, its last member without its
 *  content. Its exact divisions bound the coefficients without a content gcd at every step, which dominates the work
 *  for long coefficients. A pair proved coprime modulo a prime is answered at once, as its sequence may carry large
 *  powers of leading coefficients to reach a constant. A pair whose remainder needs no scaling is divided so first, as the sequence would carry
 *  powers of a leading coefficient that divides anyway. Where a member's degree drops by more than one, the pair is
 *  reduced instead and the sequence starts again from the reduced pair; where a member carries long powers of a factor
 *  the pair's leading coefficients share, it starts again from the last member and that one over those powers, each
 *  without its content (the pair's own low member already is), and the answer is made primitive at the end; where a division is not exact, the primitive sequence answers. */
export function primitiveGcd(a: IntegerPolynomial, b: IntegerPolynomial): bigint[] {
  const [high, low] = a.length >= b.length ? [a, b] : [b, a];
  const pair = { high: withoutContent(high), low: withoutContent(low), restarted: false };
  const primitive = (p: bigint[]): bigint[] => (pair.restarted ? withoutContent(p) : p);
  if (pair.low.length > 0 && integersProvedCoprime(pair.high, pair.low)) return [1n];
  while (pair.low.length > 0) {
    const exact = exactRemainder(pair.high, pair.low);
    if (exact !== null) {
      [pair.high, pair.low] = [pair.low, withoutContent(exact)];
      continue;
    }
    const last = subresultantSequence(pair.high, pair.low, false, LONGEST_SUBRESULTANT_DROP);
    if (last === null) return primitive(primitiveSequenceGcd(pair.high, pair.low));
    if ("restarted" in last) {
      const [before, member] = last.restarted;
      [pair.high, pair.low, pair.restarted] = [last.afterInput ? before : withoutContent(before), withoutContent(member, lead(member)), true];
      continue;
    }
    if (!("paused" in last)) return withoutContent(last.r);
    const [before, after] = last.paused;
    [pair.high, pair.low] = [withoutContent(after), withoutContent(reducedRemainder(before, after))];
  }
  return primitive(pair.high);
}

/** The primitive remainder sequence: each remainder divided by its content. */
function primitiveSequenceGcd(a: IntegerPolynomial, b: IntegerPolynomial): bigint[] {
  const state = { a: [...a], b: [...b] };
  while (state.b.length > 0) [state.a, state.b] = [state.b, withoutContent(reducedRemainder(state.a, state.b))];
  return state.a;
}

function times(a: IntegerPolynomial, b: IntegerPolynomial): bigint[] {
  if (a.length === 0 || b.length === 0) return [];
  const product = Array.from({ length: a.length + b.length - 1 }, () => 0n);
  a.forEach((x, i) => b.forEach((y, j) => (product[i + j] = (product[i + j] ?? 0n) + x * y)));
  return trimmed(product);
}

/** m·u − q·v, the step every member of the sequence and its cofactors takes. */
const stepped = (m: bigint, u: IntegerPolynomial, q: IntegerPolynomial, v: IntegerPolynomial): bigint[] => {
  const product = times(q, v);
  return trimmed(Array.from({ length: Math.max(u.length, product.length) }, (_, k) => m * (u[k] ?? 0n) - (product[k] ?? 0n)));
};

/** p / d when d divides every coefficient, else null. */
const dividedExactly = (p: readonly bigint[], d: bigint): bigint[] | null => (p.every((c) => c % d === 0n) ? p.map((c) => c / d) : null);

interface Cofactored {
  r: bigint[];
  s: bigint[];
  t: bigint[];
}

/** The next member after `before` and `last`, divided by β = g·h^δ; null where a division is not exact. */
function nextMember(before: Cofactored, last: Cofactored, divisor: bigint): Cofactored | null {
  const { quotient, remainder } = pseudoDivision(before.r, last.r);
  const m = lead(last.r) ** BigInt(before.r.length - last.r.length + 1);
  const r = dividedExactly(remainder, divisor);
  const s = dividedExactly(stepped(m, before.s, quotient, last.s), divisor);
  const t = dividedExactly(stepped(m, before.t, quotient, last.t), divisor);
  return r === null || s === null || t === null ? null : { r, s, t };
}

/** The last nonzero member r of the subresultant sequence of a and b, deg a ≥ deg b, b ≠ 0, with s·a + t·b = r: r is a
 *  multiple of gcd(a, b), and s and t the same multiple of the minimal cofactors. Null where a division the theory makes
 *  exact is not, which no input should reach. */
export function subresultantCofactors(a: IntegerPolynomial, b: IntegerPolynomial): Cofactored | null {
  const last = subresultantSequence(a, b, true, Number.POSITIVE_INFINITY);
  return last === null || "paused" in last || "restarted" in last ? null : last;
}

/** Where the sequence stopped before a drop in degree longer than it takes: the member before and the last. */
interface Paused {
  paused: readonly [bigint[], bigint[]];
}

/** Where the gcd's sequence stopped at a member carrying long powers of a factor the pair's leading coefficients share:
 *  the last member and that one over those powers. */
interface Restarted {
  restarted: readonly [bigint[], bigint[]];
  afterInput: boolean;
}

const bitLength = (n: bigint): number => (n < 0n ? -n : n).toString(2).length;
const longestBits = (p: IntegerPolynomial): number => Math.max(...p.map(bitLength));

// Euclid steps a routing gcd may take; a pair of leads needing more is treated as sharing nothing long.
const ROUTING_GCD_STEPS = 64;

/** The non-negative gcd where Euclid reaches it within ROUTING_GCD_STEPS steps, else 1. */
function routingGcd(a: bigint, b: bigint): bigint {
  const state = { a: a < 0n ? -a : a, b: b < 0n ? -b : b, steps: 0 };
  while (state.b !== 0n && state.steps < ROUTING_GCD_STEPS) [state.a, state.b, state.steps] = [state.b, state.a % state.b, state.steps + 1];
  return state.b === 0n ? state.a : 1n;
}

/** The factor the pair's leading coefficients share where it is at least half as long as their longest coefficient, else
 *  null: members of such a pair are looked at for it, as their sequence may carry growing powers of it. */
export function longSharedLead(a: IntegerPolynomial, b: IntegerPolynomial): bigint | null {
  const shared = routingGcd(lead(a), lead(b));
  return shared > 1n && 2 * bitLength(shared) >= Math.max(longestBits(a), longestBits(b)) ? shared : null;
}

/** p over the powers of the part of `shared` its leading and lowest coefficients hold that divide every coefficient,
 *  where they reach half its leading coefficient's length; else null. Modulo passes only, no content gcd. */
export function withoutSharedPowers(p: IntegerPolynomial, shared: bigint): bigint[] | null {
  const target = bitLength(lead(p));
  const factor = routingGcd(routingGcd(shared, lead(p)), p.find((c) => c !== 0n) ?? 0n);
  const state = { rest: [...p], bits: 0 };
  while (factor > 1n && 2 * state.bits < target && state.rest.every((c) => c % factor === 0n)) {
    state.rest = state.rest.map((c) => c / factor);
    state.bits += bitLength(factor) - 1;
  }
  return 2 * state.bits >= target ? state.rest : null;
}

// A member this short has too few steps left to repay a restart's extra pass.
const SHORTEST_RESTARTED_LENGTH = 5;

/** The member of the sequence of a and b over long shared powers where it restarts the sequence, else null; the shared lead
 *  is found once, at the first member long enough. */
function restartRule(a: IntegerPolynomial, b: IntegerPolynomial): (member: IntegerPolynomial) => bigint[] | null {
  const found: { looked: boolean; sharedLead: bigint | null } = { looked: false, sharedLead: null };
  return (member) => {
    if (member.length < SHORTEST_RESTARTED_LENGTH) return null;
    if (!found.looked) [found.looked, found.sharedLead] = [true, longSharedLead(a, b)];
    return found.sharedLead === null ? null : withoutSharedPowers(member, found.sharedLead);
  };
}

/** The subresultant sequence's last nonzero member, with its cofactors when `withCofactors` (else they stay empty), or
 *  where it paused before a drop in degree longer than `longestDrop`, or, without cofactors, where it restarted. */
function subresultantSequence(a: IntegerPolynomial, b: IntegerPolynomial, withCofactors: boolean, longestDrop: number): Cofactored | Paused | Restarted | null {
  const unit = withCofactors ? [1n] : [];
  const restarts = withCofactors ? null : restartRule(a, b);
  const state: { before: Cofactored; last: Cofactored; g: bigint; h: bigint; first: boolean } = {
    before: { r: [...a], s: unit, t: [] },
    last: { r: [...b], s: [], t: unit },
    g: 1n,
    h: 1n,
    first: true,
  };
  while (state.last.r.length > 1) {
    if (state.before.r.length - state.last.r.length > longestDrop) return { paused: [state.before.r, state.last.r] };
    const delta = BigInt(state.before.r.length - state.last.r.length);
    const next = nextMember(state.before, state.last, state.g * state.h ** delta);
    if (next === null) return null;
    const reduced = restarts?.(next.r) ?? null;
    if (reduced !== null) return { restarted: [state.last.r, reduced], afterInput: state.first };
    state.g = lead(state.last.r);
    const h = delta === 0n ? state.h : state.g ** delta / state.h ** (delta - 1n);
    if (delta > 0n && h * state.h ** (delta - 1n) !== state.g ** delta) return null;
    [state.before, state.last, state.h, state.first] = [state.last, next, h, false];
  }
  return state.last.r.length > 0 ? state.last : state.before;
}
