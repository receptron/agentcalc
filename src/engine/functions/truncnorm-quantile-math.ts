/**
 * truncnorm's quantile: the double nearest the root of a measure of y whose target is formed without cancelling its
 * digits. The measure is the CDF at q where y is in the lower part of the interval, the SF at 1 − q in the upper part,
 * and, on an interval across 0 with y near 0, the mass from 0 to y, signed. All come from truncnorm-mass-math, so a
 * narrow or far interval's quantile keeps the digits Φ's inverse loses there. The search halves [a, b] in the doubles' order, so it
 * ends in a bounded count of steps, and its answer never falls as the target rises.
 * The search ends with the root between two adjacent doubles, and answers the one on its side of their middle. Pure.
 */

import {
  halfMassAtMiddlePer,
  halfMassPer,
  isFlatInterval,
  massUnit,
  tailMassPer,
  LOG_TAIL_END,
  truncatedNormalLogCdf,
  truncatedNormalLogCdfAtMiddle,
  truncatedNormalTails,
  truncatedNormalTailsAtMiddle,
} from "./truncnorm-mass-math";
import { twoSum } from "./double-double-math";

const HALF = 0.5;
// Each step halves the doubles between the bracket's ends, of which there are fewer than 2^64; this cap is a margin.
const MAX_STEPS = 128;
// Where the target's share of a half's mass is below this, the root's tail is solved, else its mass from 0.
const TAIL_SHARE = 0.25;
// Between these a target is formed about ½, where q − ½ is exact; outside, from the nearer end.
const [LOWER_QUARTER, UPPER_QUARTER] = [0.25, 0.75];
// A flat interval lies within a small fraction of 0, so scaled by this its ends and steps are normal numbers, and its
// quantile is rounded to a subnormal once, at the end.
const FLAT_SCALE = 2 ** 600;
// Below this q, the smallest normal double, a tail's CDF is solved in logs: a subnormal target and the measure near its
// root carry too few digits to place it. Above, the CDF itself keeps more digits than its log would.
const LOG_TARGET_BELOW = 2 ** -1022;
// A step past a lower end above LOG_TAIL_END across which the density is flat to below a unit, and at whose end the CDF
// is a normal number: the narrowest interval the quantile does not interpolate across.
const SLOPE_PROBE = 2 ** -60;
// The density above LOG_TAIL_END is bounded below, so from an end this far from 0 the root for a subnormal q is less
// than half the end's unit away: the end itself.
const LINEAR_REACH = 2 ** -960;

/** A measure of y, increasing (1) or decreasing (−1), the value it must reach, the measure halfway between adjacent
 *  doubles, and whether it is the mass from 0. */
interface Equation {
  measure: (y: number) => number;
  atMiddle: (low: number, high: number) => number;
  direction: number;
  target: number;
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
    fromZero: false,
  };
}

/** ln CDF solved for ln q, for a q so small that the CDF itself would be rounded near the subnormals. */
const logCdfEquation = (q: number, a: number, b: number): Equation => ({
  measure: (y) => truncatedNormalLogCdf(y, a, b),
  atMiddle: (low, high) => truncatedNormalLogCdfAtMiddle(low, high, a, b),
  direction: 1,
  target: Math.log(q),
  fromZero: false,
});

/** The root of ln CDF = ln q, held at or below the CDF equation's root at the smallest normal q, so that the quantile
 *  cannot fall where the two equations meet. */
const logTailQuantile = (q: number, a: number, b: number): number => Math.min(searched(logCdfEquation(q, a, b), a, b), normalQuantile(LOG_TARGET_BELOW, a, b));

/** The part whose equation q is solved on: the lower tail, the mass from 0 (across 0 only), or the upper tail. */
type Part = "lower" | "middle" | "upper";

/** Across 0, the lower tail where q's share of the mass is within a quarter of the lower half's, the upper likewise,
 *  else the middle. Each test rounds monotonically in q, so the parts follow one another in q's order. */
function partOf(q: number, halves: Halves): Part {
  const total = halves.below + halves.above;
  if (q * total <= TAIL_SHARE * halves.below) return "lower";
  return (1 - q) * total <= TAIL_SHARE * halves.above ? "upper" : "middle";
}

/** Each q's part on [a, b]: across 0 by its share of each half's mass; else the lower tail up to ½, the upper above. */
function partsOf(a: number, b: number): (q: number) => Part {
  if (!(a < 0 && b > 0)) return (q) => (q <= HALF ? "lower" : "upper");
  const halves = halvesOf(a, b);
  return (q) => partOf(q, halves);
}

/** The CDF at q from the lower part; the SF at 1 − q from the upper; across 0 the mass from 0
 *  where y is near 0. */
function equationOf(q: number, a: number, b: number): Equation {
  if (!(a < 0 && b > 0)) return tailEquation(q, a, b, q <= HALF);
  const halves = halvesOf(a, b);
  const part = partOf(q, halves);
  return part === "middle" ? fromZeroEquation(q, halves) : tailEquation(q, a, b, part === "lower");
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

/** The bracket narrowed by y's side of the root: a y whose measure is on the target becomes its low end. */
function narrowed(state: Bracket, measure: number, equation: Equation): Bracket {
  const excess = equation.direction * (measure - equation.target);
  return excess > 0 ? { ...state, high: state.y } : { ...state, low: state.y };
}

/** Of adjacent low < high around the root, the one on the root's side of their middle; an infinite end is never it. */
function nearerEnd({ low, high }: Bracket, equation: Equation): number {
  if (!Number.isFinite(low) || !Number.isFinite(high)) return Number.isFinite(low) ? low : high;
  return equation.direction * (equation.atMiddle(low, high) - equation.target) >= 0 ? low : high;
}

/** The search by halving [a, b] in the doubles' order: its path depends on the target alone, so equal targets take the
 *  same path and a larger one never ends below a smaller, even where rounding leaves the measure not monotone. */
function searched(equation: Equation, a: number, b: number): number {
  const state: Bracket = { y: orderMiddle(a, b), low: a, high: b };
  for (let step = 0; step < MAX_STEPS && orderWidth(state) > 1n; step += 1) {
    Object.assign(state, narrowed(state, equation.measure(state.y), equation));
    state.y = orderMiddle(state.low, state.high);
  }
  return nearerEnd(state, equation);
}

/** The root of q's own equation. */
function rootOf(q: number, a: number, b: number): number {
  const equation = equationOf(q, a, b);
  // The mass from 0 is 0 only at 0.
  if (equation.fromZero && equation.target === 0) return 0;
  return searched(equation, a, b);
}

/** The largest q in [0, 1] that `holds` (true up to a point, then false), found by halving in the doubles' order. */
function lastHolding(holds: (q: number) => boolean): number {
  const bracket = { low: 0, high: 1 };
  while (ordinalOf(bracket.high) - ordinalOf(bracket.low) > 1n) {
    const middle = orderMiddle(bracket.low, bracket.high);
    Object.assign(bracket, holds(middle) ? { low: middle } : { high: middle });
  }
  return holds(bracket.high) ? bracket.high : bracket.low;
}

const nextUp = (x: number): number => doubleAt(ordinalOf(x) + 1n);

/** Each part's equation rounds its target its own way, so the root at the last q of one part may pass the root at the
 *  first q of the next. A tail's root is held at or below the next part's first root (the lower tail) or at or above
 *  the previous part's last root (the upper), so that the quantile cannot fall where two parts meet. */
function normalQuantile(q: number, a: number, b: number): number {
  const partAt = partsOf(a, b);
  const part = partAt(q);
  if (part === "lower") return Math.min(rootOf(q, a, b), rootOf(nextUp(lastHolding((p) => partAt(p) === "lower")), a, b));
  if (part === "upper")
    return Math.max(
      rootOf(q, a, b),
      rootOf(
        lastHolding((p) => partAt(p) !== "upper"),
        a,
        b,
      ),
    );
  return rootOf(q, a, b);
}

/** Below the smallest normal q with a lower end above LOG_TAIL_END, the root lies a step of a few times the smallest
 *  normal at most from a, across which the density is flat: y = a + q·w/CDF(a + w) for a short w. The CDF there is a
 *  subnormal too coarse to tell the doubles near the root apart, so the step is formed scaled, and held at or below
 *  the quantile at the smallest normal q. */
function linearTailQuantile(q: number, a: number, b: number): number {
  if (Math.abs(a) >= LINEAR_REACH) return a;
  const probe = a + SLOPE_PROBE;
  const step = q * FLAT_SCALE * ((probe - a) / truncatedNormalTails(probe, a, b).cdf);
  return Math.min((a * FLAT_SCALE + step) / FLAT_SCALE, normalQuantile(LOG_TARGET_BELOW, a, b));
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

/** The y in [a, b] with P(Y ≤ y) = q for the normal cut to [a, b]; `start`, the caller's estimate, is answered at q of 0
 *  or 1. */
export function polishedTruncnormQuantile(start: number, q: number, a: number, b: number): number {
  if (!(q > 0 && q < 1 && a < b)) return start;
  if (isFlatInterval(a, b)) return flatQuantile(q, a, b);
  if (q < LOG_TARGET_BELOW) return a <= LOG_TAIL_END ? logTailQuantile(q, a, b) : linearTailQuantile(q, a, b);
  return normalQuantile(q, a, b);
}
