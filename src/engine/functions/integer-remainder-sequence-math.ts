/**
 * Euclid's remainder sequence for polynomials with integer coefficients (lowest degree first), worked over the integers
 * so that no fraction is formed: pseudo-division, and the subresultant sequence for the gcd and, with its cofactors,
 * for the extended gcd (Knuth, TAOCP vol. 2, §4.6.1; Brown and Traub 1971). Each remainder
 * is a nonzero multiple of the one Euclid's algorithm over the rationals forms, so the gcd and the cofactors, once made
 * monic, are the same. Pure.
 */

export type IntegerPolynomial = readonly bigint[];

const trimmed = (p: readonly bigint[]): bigint[] => p.slice(0, p.findLastIndex((c) => c !== 0n) + 1);
const lead = (p: IntegerPolynomial): bigint => p.at(-1) ?? 0n;

/** The non-negative greatest common divisor. */
export const bigGcd = (a: bigint, b: bigint): bigint => {
  const state = { a: a < 0n ? -a : a, b: b < 0n ? -b : b };
  while (state.b !== 0n) [state.a, state.b] = [state.b, state.a % state.b];
  return state.a;
};

/** p over the gcd of its coefficients. */
export function withoutContent(p: IntegerPolynomial): bigint[] {
  const content = p.reduce((divisor, c) => bigGcd(divisor, c), 0n) || 1n;
  return p.map((c) => c / content);
}

/** The dividend's coefficients, each multiplied by lc(b) only when a step reads or changes it: scaling every
 *  coefficient at every step would make a long dividend over a short divisor quadratic. */
interface LazyRest {
  values: bigint[];
  scaledSteps: number[];
}

/** The coefficient at `place` as it stands after `steps` steps. */
function caughtUp(rest: LazyRest, place: number, steps: number, leading: bigint): bigint {
  const behind = steps - (rest.scaledSteps[place] ?? 0);
  if (behind > 0) rest.values[place] = (rest.values[place] ?? 0n) * leading ** BigInt(behind);
  rest.scaledSteps[place] = steps;
  return rest.values[place] ?? 0n;
}

/** q and r with lc(b)^(deg a − deg b + 1)·a = q·b + r and deg r < deg b, for b ≠ 0 and deg a ≥ deg b. */
export function pseudoDivision(a: IntegerPolynomial, b: IntegerPolynomial): { quotient: bigint[]; remainder: bigint[] } {
  const [steps, leading] = [a.length - b.length + 1, lead(b)];
  const rest: LazyRest = { values: [...a], scaledSteps: a.map(() => 0) };
  const quotient = Array.from({ length: steps }, () => 0n);
  Array.from({ length: steps }, (_, step) => step).forEach((step) => {
    const shift = steps - 1 - step;
    const factor = caughtUp(rest, shift + b.length - 1, step, leading);
    quotient[shift] = factor * leading ** BigInt(steps - 1 - step);
    b.forEach((c, k) => (rest.values[shift + k] = caughtUp(rest, shift + k, step, leading) * leading - factor * c));
    b.forEach((_, k) => (rest.scaledSteps[shift + k] = step + 1));
  });
  const remainder = b.slice(1).map((_, place) => caughtUp(rest, place, steps, leading));
  return { quotient: trimmed(quotient), remainder: trimmed(remainder) };
}

/** A primitive multiple of gcd(a, b): the last member of the subresultant sequence without its content. Its exact
 *  divisions keep the coefficients as small as the primitive sequence's without a content gcd at every step, which
 *  dominates the work for long coefficients; the primitive sequence answers where a division is not exact. */
export function primitiveGcd(a: IntegerPolynomial, b: IntegerPolynomial): bigint[] {
  const [high, low] = a.length >= b.length ? [withoutContent(a), withoutContent(b)] : [withoutContent(b), withoutContent(a)];
  if (low.length === 0) return high;
  const last = subresultantSequence(high, low, false);
  return last === null ? primitiveSequenceGcd(high, low) : withoutContent(last.r);
}

/** The primitive remainder sequence: each remainder divided by its content. */
function primitiveSequenceGcd(a: IntegerPolynomial, b: IntegerPolynomial): bigint[] {
  const state = { a: [...a], b: [...b] };
  while (state.b.length > 0) [state.a, state.b] = [state.b, withoutContent(pseudoDivision(state.a, state.b).remainder)];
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
export const subresultantCofactors = (a: IntegerPolynomial, b: IntegerPolynomial): Cofactored | null => subresultantSequence(a, b, true);

/** The subresultant sequence's last nonzero member, with its cofactors when `withCofactors` (else they stay empty). */
function subresultantSequence(a: IntegerPolynomial, b: IntegerPolynomial, withCofactors: boolean): Cofactored | null {
  const unit = withCofactors ? [1n] : [];
  const state: { before: Cofactored; last: Cofactored; g: bigint; h: bigint } = {
    before: { r: [...a], s: unit, t: [] },
    last: { r: [...b], s: [], t: unit },
    g: 1n,
    h: 1n,
  };
  while (state.last.r.length > 0) {
    const delta = BigInt(state.before.r.length - state.last.r.length);
    const next = nextMember(state.before, state.last, state.g * state.h ** delta);
    if (next === null) return null;
    state.g = lead(state.last.r);
    const h = delta === 0n ? state.h : state.g ** delta / state.h ** (delta - 1n);
    if (delta > 0n && h * state.h ** (delta - 1n) !== state.g ** delta) return null;
    [state.before, state.last, state.h] = [state.last, next, h];
  }
  return state.before;
}
