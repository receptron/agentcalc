/**
 * The parabola through three known points, at x: what scipy's CubicSpline defines for three points under
 * not-a-knot at both ends. Worked in Newton form from the known point nearest x, so a known x answers its
 * known y exactly and the rounding grows with the distance from the nearest point, not from a far one. No
 * step compares a width with 1, so points shifted by powers of two answer the same, shifted. Pure.
 */

import type { KnownPoints } from "./interpolation-math";

const at = (values: readonly number[], index: number): number => values[index] ?? 0;

const slopeBetween = ({ xs, ys }: KnownPoints, from: number, to: number): number => (at(ys, to) - at(ys, from)) / (at(xs, to) - at(xs, from));

/** Index of the known point nearest x of three; ties go to the earlier one. */
function nearestOf(xs: readonly number[], x: number): number {
  const distances = xs.map((known) => Math.abs(x - known));
  return distances.reduce((nearest, distance, i) => (distance < at(distances, nearest) ? i : nearest), 0);
}

/** The other point the Newton form starts its line to from `anchor`: the middle point from an end, and from
 *  the middle the end on x's side. */
function partnerOf(xs: readonly number[], anchor: number, x: number): number {
  if (anchor !== 1) return 1;
  return x < at(xs, 1) ? 0 : 2;
}

/** The parabola through the three known points (x rising) at x. */
export function parabolaAt(points: KnownPoints, x: number): number {
  const { xs, ys } = points;
  const curvature = (slopeBetween(points, 1, 2) - slopeBetween(points, 0, 1)) / (at(xs, 2) - at(xs, 0));
  const anchor = nearestOf(xs, x);
  const partner = partnerOf(xs, anchor, x);
  const slope = slopeBetween(points, anchor, partner);
  return at(ys, anchor) + (x - at(xs, anchor)) * (slope + curvature * (x - at(xs, partner)));
}
