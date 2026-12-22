/**
 * truncnorm's quantile: the double nearest the root of a measure of y whose target is formed without cancelling its
 * digits. The measure is the CDF at q where y is in the lower part of the interval, the SF at 1 − q in the upper part,
 * and, on an interval across 0 with y near 0, the mass from 0 to y, signed. All come from truncnorm-mass-math, so a
 * narrow or far interval's quantile keeps the digits Φ's inverse loses there. From a start, Newton's method shrinks a
 * bracket of [a, b] around the root; where it leaves the bracket or the bracket fails to halve in the doubles' order
 * over two steps, the bracket is halved in that order, so the search ends within a bounded count of steps.
 * The search ends with the root between two adjacent doubles, and answers the one on its side of their middle. Pure.
 */

import {
  halfNormalMass,
  halfNormalMassAtMiddle,
  isFlatInterval,
  tailMass,
  truncatedNormalLogDensity,
  truncatedNormalTails,
  truncatedNormalTailsAtMiddle,
} from "./truncnorm-mass-math";

const HALF = 0.5;
// Each pair of steps at least halves the doubles between the bracket's ends, of which there are fewer than 2^64.
const MAX_STEPS = 400;
// Where the target's share of a half's mass is below this, the root's tail is solved, else its mass from 0.
const TAIL_SHARE = 0.25;
// Between these the mass-from-0 target is formed about ½, where q − ½ is exact; outside, from the nearer end.
const [LOWER_QUARTER, UPPER_QUARTER] = [0.25, 0.75];

/** A measure of y, increasing (1) or decreasing (−1), the value it must reach, and the measure halfway between
 *  adjacent doubles. */
interface Equation {
  measure: (y: number) => number;
  atMiddle: (low: number, high: number) => number;
  direction: number;
  target: number;
}

interface Bracket {
  y: number;
  low: number;
  high: number;
}

/** Φ(y) − ½, signed, on an interval across 0. */
const massFromZero = (y: number): number => (y < 0 ? -halfNormalMass(-y) : halfNormalMass(y));

/** (Φ(b) − ½) − (½ − Φ(a)) for a < 0 < b, halved: the mass between the halves' reaches, so it does not cancel. */
const halvesGap = (a: number, b: number): number => (b >= -a ? HALF * tailMass(-a, b) : -HALF * tailMass(b, -a));

/** Φ(root) − ½ = q·total − below, from whichever form keeps q's digits: the lower end's, the upper's, or about ½. */
function massTarget(q: number, a: number, b: number): number {
  const [below, above] = [halfNormalMass(-a), halfNormalMass(b)];
  const total = below + above;
  if (q < LOWER_QUARTER) return q * total - below;
  if (q > UPPER_QUARTER) return above - (1 - q) * total;
  return (q - HALF) * total + halvesGap(a, b);
}

/** The CDF at q from the lower part, the SF at 1 − q from the upper; across 0 the mass from 0 where y is near 0. */
function equationOf(q: number, a: number, b: number): Equation {
  const cdf: Equation = {
    measure: (y) => truncatedNormalTails(y, a, b).cdf,
    atMiddle: (low, high) => truncatedNormalTailsAtMiddle(low, high, a, b).cdf,
    direction: 1,
    target: q,
  };
  const sf: Equation = {
    measure: (y) => truncatedNormalTails(y, a, b).sf,
    atMiddle: (low, high) => truncatedNormalTailsAtMiddle(low, high, a, b).sf,
    direction: -1,
    target: 1 - q,
  };
  if (!(a < 0 && b > 0)) return q <= HALF ? cdf : sf;
  const [below, above] = [halfNormalMass(-a), halfNormalMass(b)];
  const total = below + above;
  if (q * total <= TAIL_SHARE * below) return cdf;
  if ((1 - q) * total <= TAIL_SHARE * above) return sf;
  return { measure: massFromZero, atMiddle: halfNormalMassAtMiddle, direction: 1, target: massTarget(q, a, b) };
}

/** The slope of the equation's measure at y: the density, times the interval's mass for the mass from 0. */
function slopeAt(y: number, equation: Equation, a: number, b: number): number {
  const density = Math.exp(truncatedNormalLogDensity(y, a, b));
  const scale = equation.measure === massFromZero ? halfNormalMass(-a) + halfNormalMass(b) : 1;
  return equation.direction * density * scale;
}

/** A double's place in the doubles' order, so that halving places halves the doubles between two ends. */
function ordinalOf(x: number): bigint {
  const view = new DataView(new ArrayBuffer(Float64Array.BYTES_PER_ELEMENT));
  view.setFloat64(0, Math.abs(x));
  const place = view.getBigInt64(0);
  return x < 0 ? -place : place;
}

function doubleAt(ordinal: bigint): number {
  const view = new DataView(new ArrayBuffer(Float64Array.BYTES_PER_ELEMENT));
  view.setBigInt64(0, ordinal < 0n ? -ordinal : ordinal);
  const magnitude = view.getFloat64(0);
  return ordinal < 0n ? -magnitude : magnitude;
}

/** The double halfway in order between low and high. */
const orderMiddle = (low: number, high: number): number => doubleAt((ordinalOf(low) + ordinalOf(high)) / 2n);

const orderWidth = ({ low, high }: Bracket): bigint => ordinalOf(high) - ordinalOf(low);

/** The bracket narrowed by y's side of the root; the measure at y on its target exactly ends the search at y. */
function narrowed(state: Bracket, measure: number, equation: Equation): Bracket {
  const excess = equation.direction * (measure - equation.target);
  return excess > 0 ? { ...state, high: state.y } : { ...state, low: state.y };
}

/** The next y in the narrowed bracket: Newton's, or the bracket's middle in order where Newton leaves it or the bracket
 *  has not halved in two steps. */
function nextY(bracket: Bracket, measure: number, equation: Equation, mustHalve: boolean, a: number, b: number): number {
  const newton = bracket.y - (measure - equation.target) / slopeAt(bracket.y, equation, a, b);
  const inside = newton > bracket.low && newton < bracket.high;
  return inside && !mustHalve ? newton : orderMiddle(bracket.low, bracket.high);
}

/** Of adjacent low < high around the root, the one on the root's side of their middle; an infinite end is never it. */
function nearerEnd({ low, high }: Bracket, equation: Equation): number {
  if (!Number.isFinite(low) || !Number.isFinite(high)) return Number.isFinite(low) ? low : high;
  return equation.direction * (equation.atMiddle(low, high) - equation.target) >= 0 ? low : high;
}

/** The search from `start` where it is in [a, b], else from the middle of [a, b] in order. */
function searched(start: number, equation: Equation, a: number, b: number): number {
  const state: Bracket = { y: start >= a && start <= b ? start : orderMiddle(a, b), low: a, high: b };
  const widths: bigint[] = [];
  for (let step = 0; step < MAX_STEPS && orderWidth(state) > 1n; step += 1) {
    const measure = equation.measure(state.y);
    if (measure === equation.target) return state.y;
    Object.assign(state, narrowed(state, measure, equation));
    widths.push(orderWidth(state));
    const mustHalve = widths.length > 2 && orderWidth(state) * 2n > (widths.at(-3) ?? 0n);
    state.y = nextY(state, measure, equation, mustHalve, a, b);
  }
  return nearerEnd(state, equation);
}

/** The y in [a, b] with P(Y ≤ y) = q for the normal cut to [a, b], from `start`; `start` itself at q of 0 or 1. */
export function polishedTruncnormQuantile(start: number, q: number, a: number, b: number): number {
  if (!(q > 0 && q < 1 && a < b)) return start;
  if (isFlatInterval(a, b)) return q <= HALF ? a + q * (b - a) : b - (1 - q) * (b - a);
  const equation = equationOf(q, a, b);
  // The mass from 0 is 0 only at 0, which Newton nears by a factor of its rounding per step and need not reach.
  if (equation.measure === massFromZero && equation.target === 0) return 0;
  return searched(start, equation, a, b);
}
