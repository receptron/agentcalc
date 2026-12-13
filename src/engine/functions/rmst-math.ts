/**
 * The restricted mean survival time, as lifelines' restricted_mean_survival_time on a fitted
 * KaplanMeierFitter: the area under the Kaplan-Meier curve from 0 to the horizon, and the variance
 * lifelines answers with it, E[min(T, τ)²] − RMST² with E[min(T, τ)²] = 2∫₀^τ t·S(t) dt. Both integrals
 * are of a step function, so they are sums over its steps.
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

/** RMST and its variance at `horizon` (at or above 0). */
export function restrictedMean(subjects: readonly Subject[], horizon: number): RestrictedMean {
  const pieces = piecesUpTo(subjects, horizon);
  const rmst = pieces.reduce((total, { from, to, survival }) => total + survival * (to - from), 0);
  const secondMoment = pieces.reduce((total, { from, to, survival }) => total + survival * (to * to - from * from), 0);
  return { rmst, variance: secondMoment - rmst * rmst };
}
