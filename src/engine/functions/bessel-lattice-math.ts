/**
 * Bessel functions J and Y of a real order for x where Hankel's expansions hold at a small order: J_μ and Y_μ for
 * |μ| ≤ 3/2 from them (DLMF 10.17.3–10.17.4), and from there along the lattice μ + n by the three-term recurrence
 * (DLMF 10.6.1): upwards for Y, which it carries stably, and downwards from far above for J (Miller's method),
 * scaled to the J_μ and J_μ₊₁ found directly. Each value comes with a bound on its error. Pure.
 */

import { ddAdd, ddCos, ddDivideBy, ddMultiply, ddNegate, ddOf, ddReduceTwoPi, ddSin, ddValue, REDUCIBLE_BELOW, type DoubleDouble } from "./double-double-math";
import { cosPi, sinPi } from "./gamma-real-math";
import { timesPowerOfTwo } from "./scaledNumber";

export interface Bounded {
  value: number;
  error: number;
}

const QUARTER = 0.25;
const MAX_TERMS = 5000;
const NEGLIGIBLE = 2 ** -110;
const ROUNDING = 2 ** -53;
// The roundings in forming J_μ and Y_μ from Hankel's sums: the phase's sine and cosine, the envelope, the products and sum.
const STARTING_ROUNDINGS = 8;
// A step of the recurrence in pairs rounds to about this, relative to the larger solution.
const PAIR_ROUNDING = 2 ** -100;
const PI_PAIR: DoubleDouble = { hi: Math.PI, lo: 1.2246467991473532e-16 };
const TWO_OVER_PI = 2 / Math.PI;
// Past REDUCIBLE_BELOW only Y's size is known: within the envelope times Hankel's P and Q, which are 1 and 0 to far
// below a double's rounding for an order whose square is far below x; twice the envelope bounds it.
const SWING_BOUND = 2;
// The phase x − (μ/2 + ¼)π, reduced by whole turns in pairs, is known to about 2^−106·x (ddReduceTwoPi); a few roundings more.
const PHASE_ROUNDING = 2 ** -104;
// Miller's recurrence starts this far past the larger of x and the highest order wanted, plus MILLER_SPREAD·√ of it.
const MILLER_EXTRA = 20;
const MILLER_SPREAD = 13;
// The downward recurrence's values are brought back near 1 when they pass 2^RESCALE_PAST.
const RESCALE_PAST = 500;

/** √(2/(πx)), the size of J and Y's oscillation. */
export const besselEnvelope = (x: number): number => Math.sqrt(TWO_OVER_PI / x);

interface AsymptoticSum {
  sum: number;
  least: number;
  terms: number;
}

/** Σ sign(k)·tₖ for terms each from the last by `ratio(k)`, stopped before the least term, or once a term no longer
 *  counts and at least `minTerms` are in; `least` is the first term left out and `terms` how many were summed. */
export function asymptoticSum(first: number, ratio: (k: number) => number, sign: (k: number) => number, minTerms = 0): AsymptoticSum {
  const state = { sum: 0, term: first };
  for (let k = 0; k < MAX_TERMS; k += 1) {
    const next = state.term * ratio(k);
    if (!(Math.abs(next) < Math.abs(state.term))) return { sum: state.sum, least: Math.abs(state.term), terms: k };
    state.sum += sign(k) * state.term;
    if (k + 1 >= minTerms && Math.abs(next) <= NEGLIGIBLE * Math.abs(state.sum)) return { sum: state.sum, least: Math.abs(next), terms: k + 1 };
    state.term = next;
  }
  return { sum: Number.NaN, least: Number.POSITIVE_INFINITY, terms: MAX_TERMS };
}

const BY_PAIRS = (k: number): number => (Math.floor(k / 2) % 2 === 0 ? 1 : -1);

interface BesselPair {
  j: number;
  y: number;
}

interface HankelValues extends BesselPair {
  least: number;
}

/** J_μ(x) and Y_μ(x) by Hankel's expansions, with the least term either sum stopped at (times the envelope). */
function hankel(mu: number, x: number): HankelValues {
  const square = 4 * mu * mu;
  const ratio = (k: number): number => (square - (2 * k + 1) ** 2) / (8 * (k + 1) * x);
  const phase = ddReduceTwoPi(ddAdd(ddOf(x), ddMultiply(PI_PAIR, ddOf(-(mu / 2 + QUARTER)))));
  const p = asymptoticSum(1, ratio, (k) => (k % 2 === 0 ? BY_PAIRS(k) : 0));
  const q = asymptoticSum(1, ratio, (k) => (k % 2 === 1 ? BY_PAIRS(k) : 0));
  const [cos, sin, envelope] = [ddCos(phase), ddSin(phase), besselEnvelope(x)];
  return { j: envelope * (cos * p.sum - sin * q.sum), y: envelope * (sin * p.sum + cos * q.sum), least: envelope * Math.max(p.least, q.least) };
}

/** The lattice point μ = order − round(order), in [−½, ½], and the steps n = round(order) from it. */
const latticeOf = (order: number): { mu: number; steps: number } => ({ mu: order - Math.round(order), steps: Math.round(order) });

/** 2(μ + n)/x, the recurrence's factor at μ + n, as a pair. */
const factorAt = (mu: number, n: number, x: number): DoubleDouble => ddDivideBy(ddAdd(ddOf(2 * mu), ddOf(2 * n)), x);

/** factor·at − from, the recurrence's step in either direction. */
const stepped = (factor: DoubleDouble, at: DoubleDouble, from: DoubleDouble): DoubleDouble => ddAdd(ddMultiply(factor, at), ddNegate(from));

/** The relative error J_μ and Y_μ start with: Hankel's least term over the envelope, the phase's, and the roundings in forming them. */
const startingError = (low: HankelValues, high: HankelValues, x: number): number =>
  Math.max(low.least, high.least) / besselEnvelope(x) + STARTING_ROUNDINGS * ROUNDING + PHASE_ROUNDING * x;

interface UpwardState {
  previous: { j: DoubleDouble; y: DoubleDouble };
  at: { j: DoubleDouble; y: DoubleDouble };
  largest: number;
}

const pairOf = (values: BesselPair): { j: DoubleDouble; y: DoubleDouble } => ({ j: ddOf(values.j), y: ddOf(values.y) });

/** J and Y at μ + n for n ≥ 0 from μ and μ + 1 upwards in pairs, with one error bound for both read off the larger
 *  of the two: an error in the starting values grows with the faster-growing solution. That is Y, whose value it
 *  bounds; J it bounds only while n ≤ x, where neither solution outgrows the other. */
function upwards(order: number, x: number): BesselPair & { error: number } {
  const { mu, steps } = latticeOf(order);
  const [low, high] = [hankel(mu, x), hankel(mu + 1, x)];
  const size = (values: { j: DoubleDouble; y: DoubleDouble }): number => Math.max(Math.abs(values.j.hi), Math.abs(values.y.hi));
  const state: UpwardState = { previous: pairOf(low), at: pairOf(high), largest: Math.max(size(pairOf(low)), size(pairOf(high))) };
  for (let n = 1; n < steps; n += 1) {
    const factor = factorAt(mu, n, x);
    [state.previous, state.at] = [state.at, { j: stepped(factor, state.at.j, state.previous.j), y: stepped(factor, state.at.y, state.previous.y) }];
    state.largest = Math.max(state.largest, size(state.at));
  }
  const at = steps === 0 ? state.previous : state.at;
  const relative = startingError(low, high, x) + steps * PAIR_ROUNDING;
  return { j: ddValue(at.j), y: ddValue(at.y), error: relative * Math.max(state.largest, besselEnvelope(x)) };
}

interface MillerState {
  above: DoubleDouble;
  at: DoubleDouble;
  exponent: number;
}

/** One step down, the pair brought back near 1 once it passes 2^RESCALE_PAST. */
function millerStep(state: MillerState, mu: number, n: number, x: number): MillerState {
  const below = stepped(factorAt(mu, n, x), state.at, state.above);
  const shift = Math.abs(below.hi) > 2 ** RESCALE_PAST ? RESCALE_PAST : 0;
  const scaled = (pair: DoubleDouble): DoubleDouble => ({ hi: timesPowerOfTwo(pair.hi, -shift), lo: timesPowerOfTwo(pair.lo, -shift) });
  return { above: scaled(state.at), at: scaled(below), exponent: state.exponent + shift };
}

/** J_μ₊ₙ(x) for n = 0 … top by Miller's method in pairs, normalised to J_μ and J_μ₊₁ by least squares; their
 *  starting error is, to the pairs' rounding, that of every value. */
export function besselJLattice(mu: number, x: number, top: number): { values: number[]; relative: number } {
  const start = Math.ceil(Math.max(top, x) + MILLER_EXTRA + MILLER_SPREAD * Math.sqrt(Math.max(top, x)));
  const values: number[] = [];
  const exponents: number[] = [];
  const state = { current: { above: ddOf(0), at: ddOf(1), exponent: 0 } };
  for (let n = start; n > 0; n -= 1) {
    if (n <= top) [values[n], exponents[n]] = [ddValue(state.current.at), state.current.exponent];
    state.current = millerStep(state.current, mu, n, x);
  }
  const { above, at, exponent } = state.current;
  [values[0], exponents[0]] = [ddValue(at), exponent];
  const [low, high] = [hankel(mu, x), hankel(mu + 1, x)];
  const [f0, f1] = [ddValue(at), ddValue(above)];
  const scale = (low.j * f0 + high.j * f1) / (f0 * f0 + f1 * f1);
  const normalised = values.map((value, n) => timesPowerOfTwo(value * scale, (exponents[n] ?? 0) - exponent));
  return { values: normalised, relative: startingError(low, high, x) + start * PAIR_ROUNDING };
}

/** J_ν(x) for ν > x ≥ 0 by Miller's method, where it is the recurrence's small solution. */
function besselJPastTurning(order: number, x: number): Bounded {
  const { mu, steps } = latticeOf(order);
  const { values, relative } = besselJLattice(mu, x, steps);
  const value = values[steps] ?? Number.NaN;
  return { value, error: relative * Math.abs(value) };
}

/** Y_v(x) for real v whose square is far below x past REDUCIBLE_BELOW: upwards from the lattice for v ≥ 0, and for v = −ν < 0 by
 *  Y_−ν = sin(νπ)J_ν + cos(νπ)Y_ν (DLMF 10.4.5 rearranged), with J_ν by Miller's method once ν is past x. */
export function besselYReal(v: number, x: number): Bounded {
  if (x >= REDUCIBLE_BELOW) return { value: 0, error: SWING_BOUND * besselEnvelope(x) };
  const up = upwards(Math.abs(v), x);
  if (v >= 0) return { value: up.y, error: up.error };
  const j = -v <= x ? { value: up.j, error: up.error } : besselJPastTurning(-v, x);
  const [cos, sin] = [cosPi(-v), sinPi(-v)];
  return { value: sin * j.value + cos * up.y, error: Math.abs(sin) * j.error + Math.abs(cos) * up.error };
}
