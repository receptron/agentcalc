/**
 * TAN, COT, SEC and CSC of a series a, worked exactly from the doubles given and a start that is itself rounded, each
 * coefficient carried with a bound on the error that start's rounding leaves in it. g = TAN or COT solves the Riccati
 * equation g′ = σ·a′·(1 + g²) and h = SEC or CSC solves h′ = σ·a′·h·g (σ = 1 for TAN and SEC, −1 for COT and CSC).
 * Scaled by k!, G_k = k!·g_k = σ Σ_{j=1}^{k} j·a_j·U_{k−j}·(k−1)!/(k−j)! with U_m = m!·(1 + g²)_m, so every step is a
 * whole number times a power of two; a coefficient is answered only where its bound is within ERROR_LIMIT of itself,
 * as a rounded start can cancel into a wrong coefficient however exactly the rest is worked. Pure.
 */

import { dyadicOf, factorialsUpTo, nearest, ONE, plus, times, whole, ZERO, type Dyadic } from "./exact-power-series-math";

/** A dyadic value and a dyadic bound on its distance from the true value. */
export interface Bounded {
  readonly value: Dyadic;
  readonly error: Dyadic;
}

// A coefficient's error bound must stay below this share of itself, the limit the other recovered series keep.
const ERROR_LIMIT_POWER = -40;
const EXACT: Dyadic = ZERO;

const magnitude = (value: Dyadic): Dyadic => ({ integer: value.integer < 0n ? -value.integer : value.integer, power: value.power });
const exactly = (value: Dyadic): Bounded => ({ value, error: EXACT });

/** A double known to within `relative` of itself. */
export const roundedStart = (start: number, relative: number): Bounded => ({
  value: dyadicOf(start),
  error: times(magnitude(dyadicOf(start)), dyadicOf(relative)),
});

const boundedPlus = (a: Bounded, b: Bounded): Bounded => ({ value: plus(a.value, b.value), error: plus(a.error, b.error) });

function boundedTimes(a: Bounded, b: Bounded): Bounded {
  const spread = plus(plus(times(magnitude(a.value), b.error), times(magnitude(b.value), a.error)), times(a.error, b.error));
  return { value: times(a.value, b.value), error: spread };
}

const scaledBy = (a: Bounded, factor: bigint): Bounded => ({ value: times(a.value, whole(factor)), error: times(a.error, magnitude(whole(factor))) });

const at = (series: readonly Bounded[], k: number): Bounded => series[k] ?? exactly(ZERO);
const sumOf = (terms: readonly Bounded[]): Bounded => terms.reduce(boundedPlus, exactly(ZERO));
/** m!·(p·q)_m from k!-scaled p and q: Σ C(m, i)·P_i·Q_{m−i}. */
function scaledProductAt(p: readonly Bounded[], q: readonly Bounded[], m: number, factorials: readonly bigint[]): Bounded {
  const binomial = (i: number): bigint => (factorials[m] ?? 1n) / ((factorials[i] ?? 1n) * (factorials[m - i] ?? 1n));
  return sumOf(Array.from({ length: m + 1 }, (_, i) => scaledBy(boundedTimes(at(p, i), at(q, m - i)), binomial(i))));
}

/** `product` worked once per degree: a degree below the series' length never changes once reached. */
function onceEach(product: (m: number) => Bounded): (m: number) => Bounded {
  const done = new Map<number, Bounded>();
  return (m) => done.get(m) ?? done.set(m, product(m)).get(m) ?? product(m);
}

/** σ Σ_{j=1}^{k} j·a_j·R_{k−j}·(k−1)!/(k−j)!, the k!-scaled coefficient of σ·∫a′·r for a k!-scaled r. */
function integratedAt(a: readonly Dyadic[], sign: bigint, r: (m: number) => Bounded, k: number, factorials: readonly bigint[]): Bounded {
  const term = (j: number): Bounded => {
    const weight = (BigInt(j) * (factorials[k - 1] ?? 1n)) / (factorials[k - j] ?? 1n);
    return scaledBy(boundedTimes(exactly(a[j] ?? ZERO), r(k - j)), weight * sign);
  };
  return sumOf(Array.from({ length: k }, (_, i) => term(i + 1)));
}

/** A k!-scaled series grown one coefficient at a time: `grow(k)` works and appends the k-th. */
interface Grower {
  readonly series: Bounded[];
  readonly grow: (k: number) => Bounded;
}

function grower(
  a: readonly number[],
  start: Bounded,
  sign: 1 | -1,
  r: (series: readonly Bounded[], factorials: readonly bigint[]) => (m: number) => Bounded,
): Grower {
  const [terms, factorials, series] = [a.map(dyadicOf), factorialsUpTo(a.length + 1), [start]];
  const product = onceEach(r(series, factorials));
  const grow = (k: number): Bounded => {
    const coefficient = integratedAt(terms, BigInt(sign), product, k, factorials);
    series.push(coefficient);
    return coefficient;
  };
  return { series, grow };
}

/** g with g′ = σ·a′·(1 + g²) and g(0) = start. */
const riccatiGrower = (a: readonly number[], start: Bounded, sign: 1 | -1): Grower =>
  grower(a, start, sign, (g, factorials) => (m) => boundedPlus(scaledProductAt(g, g, m, factorials), exactly(m === 0 ? ONE : ZERO)));

/** h with h′ = σ·a′·h·g and h(0) = start, for g's k!-scaled series grown at least to each degree h reads. */
const companionGrower = (a: readonly number[], g: readonly Bounded[], start: Bounded, sign: 1 | -1): Grower =>
  grower(a, start, sign, (h, factorials) => (m) => scaledProductAt(h, g, m, factorials));

const grownFully = ({ series, grow }: Grower, length: number): Bounded[] => {
  Array.from({ length: length - 1 }, (_, i) => i + 1).forEach(grow);
  return series;
};

/** The k!-scaled series of g with g′ = σ·a′·(1 + g²) and g(0) = start. */
export const riccatiSeries = (a: readonly number[], start: Bounded, sign: 1 | -1): Bounded[] => grownFully(riccatiGrower(a, start, sign), a.length);

/** The k!-scaled series of h with h′ = σ·a′·h·g and h(0) = start, for g's k!-scaled series. */
export const companionSeries = (a: readonly number[], g: readonly Bounded[], start: Bounded, sign: 1 | -1): Bounded[] =>
  grownFully(companionGrower(a, g, start, sign), a.length);

/** Whether |error|·2^40 ≤ |value|: an exact zero passes, an uncertain zero does not. */
const withinLimit = ({ value, error }: Bounded): boolean =>
  error.integer === 0n || plus(magnitude(value), times(error, { integer: -1n, power: -ERROR_LIMIT_POWER })).integer >= 0n;

/** The k!-scaled coefficient as the nearest double, or null where its bound is past the limit or it or its bound overflows. */
function roundedCoefficient(coefficient: Bounded, divisor: Dyadic): number | null {
  const reach = nearest(plus(magnitude(coefficient.value), coefficient.error), divisor);
  return withinLimit(coefficient) && Number.isFinite(reach) ? nearest(coefficient.value, divisor) : null;
}

/** Coefficients 1 … length − 1 from `next`, rounded, or null at the first refused, so no later one is worked. */
function roundedWhile(length: number, next: (k: number) => Bounded): number[] | null {
  const factorials = factorialsUpTo(length + 1);
  const tail: number[] = [];
  const complete = Array.from({ length: length - 1 }, (_, i) => i + 1).every((k) => {
    const rounded = roundedCoefficient(next(k), whole(factorials[k] ?? 1n));
    if (rounded !== null) tail.push(rounded);
    return rounded !== null;
  });
  return complete ? tail : null;
}

/** Each k!-scaled coefficient past the start as the nearest double, or null where one's bound is past the limit or
 *  the value or its bound overflows. */
export const roundedTail = (scaled: readonly Bounded[]): number[] | null => roundedWhile(scaled.length, (k) => at(scaled, k));

/** TAN's or COT's coefficients past the start, worked only while each is answered. */
export const exactTangentTail = (a: readonly number[], start: Bounded, sign: 1 | -1): number[] | null =>
  roundedWhile(a.length, riccatiGrower(a, start, sign).grow);

/** SEC's or CSC's coefficients past the start over TAN's or COT's g, worked only while each is answered. */
export function exactSecantTail(a: readonly number[], tangentStart: Bounded, start: Bounded, sign: 1 | -1): number[] | null {
  const g = riccatiGrower(a, tangentStart, sign);
  const h = companionGrower(a, g.series, start, sign);
  return roundedWhile(a.length, (k) => {
    if (k > 1) g.grow(k - 1);
    return h.grow(k);
  });
}
