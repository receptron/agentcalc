/**
 * truncnorm's quantile polished from a start by Newton's method on a measure of y whose target is formed without
 * cancelling its digits: the CDF at q where y is in the lower part of the interval, the SF at 1 − q in the upper part,
 * and, on an interval across 0 with y near 0, the mass from 0 to y, signed, its target from the two halves' gap. All
 * come from truncnorm-mass-math, so a narrow or far interval's quantile keeps the digits Φ's inverse loses there. Each
 * step stays inside a bracket of [a, b] that shrinks around the root; where Newton leaves it, it is halved in the
 * doubles' order, which reaches any root from any end in a few dozen halvings. A Newton step that rounds away settles
 * the root beside y. Otherwise the answer is whichever of the bracket's ends and its last point Newton puts nearest. Pure.
 */

import { nextAfter } from "./double-double-math";
import { halfNormalMass, isFlatInterval, tailMass, truncatedNormalLogDensity, truncatedNormalTails } from "./truncnorm-mass-math";

const HALF = 0.5;
const MAX_STEPS = 200;
// A Newton step this small a share of y leaves its next one below y's rounding.
const SETTLED_SHARE = 2 ** -50;
// Where the target's share of a half's mass is below this, the root's tail is solved, else its mass from 0.
const TAIL_SHARE = 0.25;

/** A measure of y, increasing (1) or decreasing (−1), and the value it must reach. */
interface Equation {
  measure: (y: number) => number;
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

/** The CDF at q from the lower part, the SF at 1 − q from the upper; across 0 the mass from 0 where y is near 0. */
function equationOf(q: number, a: number, b: number): Equation {
  const cdf: Equation = { measure: (y) => truncatedNormalTails(y, a, b).cdf, direction: 1, target: q };
  const sf: Equation = { measure: (y) => truncatedNormalTails(y, a, b).sf, direction: -1, target: 1 - q };
  if (!(a < 0 && b > 0)) return q <= HALF ? cdf : sf;
  const [below, above] = [halfNormalMass(-a), halfNormalMass(b)];
  const total = below + above;
  if (q * total <= TAIL_SHARE * below) return cdf;
  if ((1 - q) * total <= TAIL_SHARE * above) return sf;
  return { measure: massFromZero, direction: 1, target: (q - HALF) * total + halvesGap(a, b) };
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

/** The measure's excess over its target at y. */
const excessAt = (y: number, equation: Equation): number => equation.measure(y) - equation.target;

/** The side of y the root is on: 1 above, −1 below. */
const rootSide = (y: number, equation: Equation): number => (equation.direction * excessAt(y, equation) > 0 ? -1 : 1);

/** Whether the measure at y is a far tail, the mass on y's side away from 0: the SF above 0, the CDF below it. */
const isFarTail = (y: number, equation: Equation): boolean => equation.measure !== massFromZero && equation.direction * y < 0;

/** Newton's estimate of y's distance from the root: on the log of a far tail, which falls near exponentially and so is
 *  near linear across a unit where the tail itself is not; on any other measure, which is near linear there, itself. */
function newtonDistance(y: number, equation: Equation, a: number, b: number): number {
  const measure = equation.measure(y);
  if (measure === equation.target) return 0;
  const slope = Math.abs(slopeAt(y, equation, a, b));
  if (!isFarTail(y, equation)) return Math.abs(measure - equation.target) / slope;
  return measure === 0 ? Number.POSITIVE_INFINITY : (Math.abs(Math.log(measure) - Math.log(equation.target)) * measure) / slope;
}

/** Of the given ys, the one Newton puts nearest the root. */
const nearestOf = (ys: number[], equation: Equation, a: number, b: number): number =>
  ys.reduce((best, y) => (newtonDistance(y, equation, a, b) < newtonDistance(best, equation, a, b) ? y : best));

/** The bracket narrowed by y's side of the root, and Newton's next y in it, or its middle where Newton leaves it. */
function stepped(state: Bracket, equation: Equation, a: number, b: number): Bracket & { isNewton: boolean } {
  const excess = excessAt(state.y, equation);
  const [low, high] = equation.direction * excess > 0 ? [state.low, state.y] : [state.y, state.high];
  const newton = state.y - excess / slopeAt(state.y, equation, a, b);
  const isNewton = newton === state.y || (newton > low && newton < high);
  return { y: isNewton ? newton : orderMiddle(low, high), low, high, isNewton };
}

/** Where Newton's step from y rounds to y: y or its neighbour toward the root where the root lies between them, else
 *  that neighbour to search on from. The measure may be concave there, so Newton's step can undershoot the root. */
function besideRoot(y: number, equation: Equation, a: number, b: number): { answer: number } | { next: number } {
  const neighbour = nextAfter(y, rootSide(y, equation));
  if (!(neighbour >= a && neighbour <= b)) return { answer: y };
  if (rootSide(neighbour, equation) === rootSide(y, equation)) return { next: neighbour };
  return { answer: nearestOf([y, neighbour], equation, a, b) };
}

const isSettled = (state: Bracket, next: Bracket & { isNewton: boolean }): boolean =>
  ordinalOf(next.high) - ordinalOf(next.low) <= 1n || (next.isNewton && Math.abs(next.y - state.y) <= SETTLED_SHARE * Math.abs(next.y));

/** The search from `start` where it is in the bracket, else from the bracket's middle in order. A Newton step that
 *  rounds to y is settled beside y, where the measure may jump past the target between two doubles. */
function searched(start: number, equation: Equation, a: number, b: number): number {
  const state: Bracket = { y: start >= a && start <= b ? start : orderMiddle(a, b), low: a, high: b };
  for (let step = 0; step < MAX_STEPS; step += 1) {
    const next = stepped(state, equation, a, b);
    const beside = next.isNewton && next.y === state.y ? besideRoot(state.y, equation, a, b) : { next: next.y };
    if ("answer" in beside) return beside.answer;
    // A move to the neighbour is no Newton step, however short: the search goes on from there.
    const settled = beside.next !== next.y ? false : isSettled(state, next);
    Object.assign(state, { y: beside.next, low: next.low, high: next.high });
    if (settled) break;
  }
  return nearestOf([state.y, state.low, state.high], equation, a, b);
}

/** The y in [a, b] with P(Y ≤ y) = q for the normal cut to [a, b], from `start`; `start` itself at q of 0 or 1. */
export function polishedTruncnormQuantile(start: number, q: number, a: number, b: number): number {
  if (!(q > 0 && q < 1 && a < b)) return start;
  if (isFlatInterval(a, b)) return a + q * (b - a);
  const equation = equationOf(q, a, b);
  // The mass from 0 is 0 only at 0, which Newton nears by a factor of its rounding per step and need not reach.
  if (equation.measure === massFromZero && equation.target === 0) return 0;
  return searched(start, equation, a, b);
}
