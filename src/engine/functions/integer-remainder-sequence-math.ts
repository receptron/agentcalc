/**
 * Euclid's remainder sequence for polynomials with integer coefficients (lowest degree first), worked over the integers
 * so that no fraction is formed: pseudo-division, the primitive remainder sequence for the gcd, and the subresultant
 * sequence with its cofactors for the extended gcd (Knuth, TAOCP vol. 2, §4.6.1; Brown and Traub 1971). Each remainder
 * is a nonzero multiple of the one Euclid's algorithm over the rationals forms, so the gcd and the cofactors, once made
 * monic, are the same. Pure.
 */

export type IntegerPolynomial = readonly bigint[];

const trimmed = (p: readonly bigint[]): bigint[] => p.slice(0, p.findLastIndex((c) => c !== 0n) + 1);
const lead = (p: IntegerPolynomial): bigint => p.at(-1) ?? 0n;

const absolute = (a: bigint): bigint => (a < 0n ? -a : a);
const gcdOf = (a: bigint, b: bigint): bigint => (b === 0n ? absolute(a) : gcdOf(b, a % b));

/** p over the gcd of its coefficients. */
export function withoutContent(p: IntegerPolynomial): bigint[] {
  const content = p.reduce((divisor, c) => gcdOf(divisor, c), 0n) || 1n;
  return p.map((c) => c / content);
}

/** q and r with lc(b)^(deg a − deg b + 1)·a = q·b + r and deg r < deg b, for b ≠ 0 and deg a ≥ deg b. */
export function pseudoDivision(a: IntegerPolynomial, b: IntegerPolynomial): { quotient: bigint[]; remainder: bigint[] } {
  const rest = [...a];
  const quotient = Array.from({ length: a.length - b.length + 1 }, () => 0n);
  const leading = lead(b);
  for (let top = rest.length - 1; top >= b.length - 1; top -= 1) {
    const factor = rest[top] ?? 0n;
    const shift = top - b.length + 1;
    quotient.forEach((c, i) => (quotient[i] = c * leading));
    quotient[shift] = factor;
    rest.forEach((c, i) => (rest[i] = c * leading));
    b.forEach((c, k) => (rest[shift + k] = (rest[shift + k] ?? 0n) - factor * c));
  }
  return { quotient: trimmed(quotient), remainder: trimmed(rest.slice(0, b.length - 1)) };
}

/** A primitive multiple of gcd(a, b): each remainder of the sequence divided by its content. */
export function primitiveGcd(a: IntegerPolynomial, b: IntegerPolynomial): bigint[] {
  const state = { a: withoutContent(a), b: withoutContent(b) };
  if (state.a.length < state.b.length) [state.a, state.b] = [state.b, state.a];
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
export function subresultantCofactors(a: IntegerPolynomial, b: IntegerPolynomial): Cofactored | null {
  const state: { before: Cofactored; last: Cofactored; g: bigint; h: bigint } = {
    before: { r: [...a], s: [1n], t: [] },
    last: { r: [...b], s: [], t: [1n] },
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
