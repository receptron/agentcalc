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
  halfMassAtMiddlePer,
  halfMassPer,
  isFlatInterval,
  massUnit,
  tailMassPer,
  truncatedNormalLogDensity,
  truncatedNormalTails,
  truncatedNormalTailsAtMiddle,
} from "./truncnorm-mass-math";
import { twoSum } from "./double-double-math";

const HALF = 0.5;
// Each pair of steps at least halves the doubles between the bracket's ends, of which there are fewer than 2^64.
const MAX_STEPS = 400;
// Where the target's share of a half's mass is below this, the root's tail is solved, else its mass from 0.
const TAIL_SHARE = 0.25;
// Between these a target is formed about ½, where q − ½ is exact; outside, from the nearer end.
const [LOWER_QUARTER, UPPER_QUARTER] = [0.25, 0.75];
// A flat interval lies within a small fraction of 0, so scaled by this its ends and steps are normal numbers, and its
// quantile is rounded to a subnormal once, at the end.
const FLAT_SCALE = 2 ** 600;

/** A measure of y, increasing (1) or decreasing (−1), the value it must reach, the measure halfway between adjacent
 *  doubles, and its slope's ratio to the density. */
interface Equation {
  measure: (y: number) => number;
  atMiddle: (low: number, high: number) => number;
  direction: number;
  target: number;
  slopeScale: number;
  fromZero: boolean;
}

interface Bracket {
  y: number;
  low: number;
  high: number;
}

/** An interval across 0's halves' masses and half their gap, all over its mass unit. */
interface Halves {
  unit: number;
  below: number;
  above: number;
  gap: number;
}

/** The halves of a < 0 < b; their gap is the mass between their reaches, so it does not cancel. */
function halvesOf(a: number, b: number): Halves {
  const unit = massUnit(a, b);
  const gap = b >= -a ? HALF * tailMassPer(-a, b, unit) : -HALF * tailMassPer(b, -a, unit);
  return { unit, below: halfMassPer(-a, unit), above: halfMassPer(b, unit), gap };
}

/** The value at q of the form for the lower end, the upper end, or about ½, whichever keeps q's digits; an end's form is
 *  bounded by the form about ½ at its quarter, so that rounding apart the two cannot reverse the order of adjacent q. */
function quarteredForms(q: number, fromLower: (p: number) => number, fromUpper: (p: number) => number, aboutHalf: (p: number) => number): number {
  if (q < LOWER_QUARTER) return Math.min(fromLower(q), aboutHalf(LOWER_QUARTER));
  if (q > UPPER_QUARTER) return Math.max(fromUpper(q), aboutHalf(UPPER_QUARTER));
  return aboutHalf(q);
}

/** (Φ(root) − ½)/unit = q·total − below. */
function massTarget(q: number, { below, above, gap }: Halves): number {
  const total = below + above;
  return quarteredForms(
    q,
    (p) => p * total - below,
    (p) => above - (1 - p) * total,
    (p) => (p - HALF) * total + gap,
  );
}

/** The mass from 0 to y, signed, over the unit, solved for the root's. */
const fromZeroEquation = (q: number, halves: Halves): Equation => ({
  measure: (y) => (y < 0 ? -halfMassPer(-y, halves.unit) : halfMassPer(y, halves.unit)),
  atMiddle: (low, high) => halfMassAtMiddlePer(low, high, halves.unit),
  direction: 1,
  target: massTarget(q, halves),
  slopeScale: halves.below + halves.above,
  fromZero: true,
});

/** The CDF solved for q, or the SF for 1 − q. */
function tailEquation(q: number, a: number, b: number, isLower: boolean): Equation {
  const side = (tails: { cdf: number; sf: number }): number => (isLower ? tails.cdf : tails.sf);
  return {
    measure: (y) => side(truncatedNormalTails(y, a, b)),
    atMiddle: (low, high) => side(truncatedNormalTailsAtMiddle(low, high, a, b)),
    direction: isLower ? 1 : -1,
    target: isLower ? q : 1 - q,
    slopeScale: 1,
    fromZero: false,
  };
}

/** The CDF at q from the lower part, the SF at 1 − q from the upper; across 0 the mass from 0 where y is near 0. */
function equationOf(q: number, a: number, b: number): Equation {
  if (!(a < 0 && b > 0)) return tailEquation(q, a, b, q <= HALF);
  const halves = halvesOf(a, b);
  const total = halves.below + halves.above;
  if (q * total <= TAIL_SHARE * halves.below) return tailEquation(q, a, b, true);
  if ((1 - q) * total <= TAIL_SHARE * halves.above) return tailEquation(q, a, b, false);
  return fromZeroEquation(q, halves);
}

/** The slope of the equation's measure at y. */
const slopeAt = (y: number, equation: Equation, a: number, b: number): number =>
  equation.direction * Math.exp(truncatedNormalLogDensity(y, a, b)) * equation.slopeScale;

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

/** The bracket narrowed by y's side of the root: a y whose measure is on the target becomes its low end, so equal
 *  targets end at the same edge of the doubles whose measure is that target, from any start. */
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
    Object.assign(state, narrowed(state, measure, equation));
    widths.push(orderWidth(state));
    const mustHalve = widths.length > 2 && orderWidth(state) * 2n > (widths.at(-3) ?? 0n);
    state.y = nextY(state, measure, equation, mustHalve, a, b);
  }
  return nearerEnd(state, equation);
}

/** On a flat interval the quantile interpolates, from the nearer end or, about ½, from the ends' sum, whose rounding is
 *  carried and which is halved last, so that neither the offset from 0 nor a subnormal half-unit is lost. */
function flatQuantile(q: number, a: number, b: number): number {
  const [low, high] = [a * FLAT_SCALE, b * FLAT_SCALE];
  const [sum, residual] = twoSum(low, high);
  const scaled = quarteredForms(
    q,
    (p) => low + p * (high - low),
    (p) => high - (1 - p) * (high - low),
    (p) => HALF * (sum + ((2 * p - 1) * (high - low) + residual)),
  );
  return scaled / FLAT_SCALE;
}

/** The y in [a, b] with P(Y ≤ y) = q for the normal cut to [a, b], from `start`; `start` itself at q of 0 or 1. */
export function polishedTruncnormQuantile(start: number, q: number, a: number, b: number): number {
  if (!(q > 0 && q < 1 && a < b)) return start;
  if (isFlatInterval(a, b)) return flatQuantile(q, a, b);
  const equation = equationOf(q, a, b);
  // The mass from 0 is 0 only at 0, which Newton nears by a factor of its rounding per step and need not reach.
  if (equation.fromZero && equation.target === 0) return 0;
  return searched(start, equation, a, b);
}
