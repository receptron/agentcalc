/**
 * The restricted mean survival time, as lifelines' restricted_mean_survival_time on a fitted
 * KaplanMeierFitter: the area under the Kaplan-Meier curve from 0 to the horizon, and the variance
 * lifelines answers with it, that of min(T, τ). The area is a sum over the curve's steps. The variance is
 * taken about the mean over the masses min(T, τ) puts on each drop and on τ (where lifelines integrates
 * t·S(t) and subtracts the squared mean): two large moments subtracted lose every digit of a small spread.
 */

import { kaplanMeier, type Subject } from "./survival-math";

/** The restricted mean and the variance of the survival time restricted to the horizon. */
export interface RestrictedMean {
  rmst: number;
  variance: number;
}

/** A stretch [from, to) where the curve is `survival`. */
interface Piece {
  from: number;
  to: number;
  survival: number;
}

/** The curve's stretches between 0 and the horizon. */
function piecesUpTo(subjects: readonly Subject[], horizon: number): Piece[] {
  const drops = kaplanMeier(subjects).filter(({ time }) => time < horizon);
  const starts = [0, ...drops.map(({ time }) => time)];
  const levels = [1, ...drops.map(({ survival }) => survival)];
  return starts.map((from, at) => ({ from, to: starts[at + 1] ?? horizon, survival: levels[at] ?? 1 }));
}

/** Where min(T, τ) puts its probability: the curve's drop at each stretch's end, the last stretch's
 *  level at τ. A mass of 0 is left out. */
function masses(pieces: readonly Piece[]): { at: number; mass: number }[] {
  return pieces.map(({ to, survival }, index) => ({ at: to, mass: survival - (pieces[index + 1]?.survival ?? 0) })).filter(({ mass }) => mass > 0);
}

/** The variance of a distribution of point masses, taken about its mean measured from the first point,
 *  so that a mean between two representable numbers loses nothing. */
function varianceOf(points: readonly { at: number; mass: number }[]): number {
  const origin = points[0]?.at ?? 0;
  const offset = points.reduce((total, { at, mass }) => total + mass * (at - origin), 0);
  return points.reduce((total, { at, mass }) => total + mass * (at - origin - offset) * (at - origin - offset), 0);
}

/** RMST and its variance at `horizon` (at or above 0). */
export function restrictedMean(subjects: readonly Subject[], horizon: number): RestrictedMean {
  const pieces = piecesUpTo(subjects, horizon);
  const rmst = pieces.reduce((total, { from, to, survival }) => total + survival * (to - from), 0);
  return { rmst, variance: varianceOf(masses(pieces)) };
}
