/**
 * truncnorm's quantile polished from a start by Newton's method on a measure of y whose target has no cancellation:
 * the CDF at q where y is in the lower part of the interval, the SF at 1 − q in the upper part, and, on an interval
 * across 0 with y near 0, the mass from 0 to y, signed. All come from truncnorm-mass-math, so a narrow or far
 * interval's quantile keeps the digits Φ's inverse loses there. Each step stays inside a bracket of [a, b] that
 * shrinks around the root, halved where Newton leaves it; the answer is whichever of the bracket's ends and its last
 * point is nearest its target. Pure.
 */

import { nextAfter } from "./double-double-math";
import { halfNormalMass, truncatedNormalLogDensity, truncatedNormalTails } from "./truncnorm-mass-math";

const HALF = 0.5;
const MAX_STEPS = 100;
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

/** The CDF at q from the lower part, the SF at 1 − q from the upper; across 0 the mass from 0 where y is near 0. */
function equationOf(q: number, a: number, b: number): Equation {
  const cdf: Equation = { measure: (y) => truncatedNormalTails(y, a, b).cdf, direction: 1, target: q };
  const sf: Equation = { measure: (y) => truncatedNormalTails(y, a, b).sf, direction: -1, target: 1 - q };
  if (!(a < 0 && b > 0)) return q <= HALF ? cdf : sf;
  const [below, above] = [halfNormalMass(-a), halfNormalMass(b)];
  const total = below + above;
  if (q * total <= TAIL_SHARE * below) return cdf;
  if ((1 - q) * total <= TAIL_SHARE * above) return sf;
  return { measure: massFromZero, direction: 1, target: q * above - (1 - q) * below };
}

/** The slope of the equation's measure at y: the density, times the interval's mass for the mass from 0. */
function slopeAt(y: number, equation: Equation, a: number, b: number): number {
  const density = Math.exp(truncatedNormalLogDensity(y, a, b));
  const scale = equation.measure === massFromZero ? halfNormalMass(-a) + halfNormalMass(b) : 1;
  return equation.direction * density * scale;
}

/** The bracket narrowed by y's side of the root, and Newton's next y in it, or its middle where Newton leaves it. */
function stepped(state: Bracket, equation: Equation, a: number, b: number): Bracket & { isNewton: boolean } {
  const excess = equation.measure(state.y) - equation.target;
  const [low, high] = equation.direction * excess > 0 ? [state.low, state.y] : [state.y, state.high];
  const newton = state.y - excess / slopeAt(state.y, equation, a, b);
  const isNewton = newton > low && newton < high;
  return { y: isNewton ? newton : low + (high - low) / 2, low, high, isNewton };
}

/** Of the bracket's ends and its last point, the one whose measure is nearest the target. */
function nearestOf(state: Bracket, equation: Equation): number {
  const miss = (y: number): number => Math.abs(equation.measure(y) - equation.target);
  return [state.y, state.low, state.high].reduce((best, y) => (miss(y) < miss(best) ? y : best));
}

const isSettled = (state: Bracket, next: Bracket & { isNewton: boolean }): boolean =>
  next.y === state.y ||
  nextAfter(next.low, Number.POSITIVE_INFINITY) >= next.high ||
  (next.isNewton && Math.abs(next.y - state.y) <= SETTLED_SHARE * Math.abs(next.y));

/** The y in [a, b] with P(Y ≤ y) = q for the normal cut to [a, b], from `start`; `start` itself at q of 0 or 1. */
export function polishedTruncnormQuantile(start: number, q: number, a: number, b: number): number {
  if (!(q > 0 && q < 1 && a < b)) return start;
  const equation = equationOf(q, a, b);
  // The mass from 0 is 0 only at 0, which Newton nears by a factor of its rounding per step and need not reach.
  if (equation.measure === massFromZero && equation.target === 0) return 0;
  const state: Bracket = { y: start > a && start < b ? start : a + (b - a) / 2, low: a, high: b };
  for (let step = 0; step < MAX_STEPS; step += 1) {
    const next = stepped(state, equation, a, b);
    const settled = isSettled(state, next);
    Object.assign(state, { y: next.y, low: next.low, high: next.high });
    if (settled) break;
  }
  return nearestOf(state, equation);
}
