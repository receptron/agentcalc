/**
 * The Aalen-Johansen cumulative incidence of one cause, tied events of different causes taken together: at
 * each time F grows by S(t-)·c/n, S the all-cause Kaplan-Meier curve. Its variance is lifelines'
 * (Dinse and Larson's approximation)
 *   Σ (F - F_i)² d_i/(n_i(n_i - d_i)) + Σ S_{i-1}² c_i(n_i - c_i)/n_i³ - 2 Σ (F - F_i) S_{i-1} c_i/n_i²,
 * kept as running sums that move with F, and its interval lifelines' log(-log) one.
 */

import { normalQuantile } from "./distribution-math";
import { competingSteps, type CompetingSubject } from "./competing-risks-math";

/** The curve at one time with an event of any cause; a bound is null where log(-log F) is not defined. */
export interface IncidenceStep {
  time: number;
  atRisk: number;
  events: number;
  competing: number;
  incidence: number;
  variance: number;
  lower: number | null;
  upper: number | null;
}

const CONFIDENCE = 0.95;

/** The running sums: G = Σ g_i, L = Σ g_i(F - F_i), Q = Σ g_i(F - F_i)², H = Σ h_i, T = Σ h_i(F - F_i), B the middle sum. */
interface Sums {
  survival: number;
  incidence: number;
  competed: boolean;
  g: number;
  l: number;
  q: number;
  h: number;
  t: number;
  b: number;
}

/** The sums with F moved by `rise`: each earlier term's gap F - F_i grows by it. */
function moved(sums: Sums, rise: number): Sums {
  return {
    ...sums,
    incidence: sums.incidence + rise,
    q: sums.q + 2 * rise * sums.l + rise * rise * sums.g,
    l: sums.l + rise * sums.g,
    t: sums.t + rise * sums.h,
  };
}

/** One time's own terms, whose gap is 0; Greenwood's d/(n(n - d)) is left out where n = d, as it multiplies only that 0. */
function withTerms(sums: Sums, atRisk: number, cause: number, events: number): Sums {
  const lagged = sums.survival;
  const greenwood = atRisk > events ? events / (atRisk * (atRisk - events)) : 0;
  return {
    ...sums,
    g: sums.g + greenwood,
    h: sums.h + (lagged * cause) / (atRisk * atRisk),
    b: sums.b + (lagged * lagged * cause * (atRisk - cause)) / atRisk ** 3,
    survival: (lagged * (atRisk - events)) / atRisk,
  };
}

/** The interval exp(-exp(log(-log F) ± z·√V/(F|log F|))), null where F is 0 or 1. */
function bounds(incidence: number, variance: number): [number | null, number | null] {
  if (incidence <= 0 || incidence >= 1) return [null, null];
  const z = normalQuantile(1 - (1 - CONFIDENCE) / 2);
  const spread = (z * Math.sqrt(variance)) / (incidence * Math.abs(Math.log(incidence)));
  const centre = Math.log(-Math.log(incidence));
  return [Math.exp(-Math.exp(centre + spread)), Math.exp(-Math.exp(centre - spread))];
}

/** The sums after one time: F is exactly 1, its variance 0, where everyone still at risk has the cause and no other cause came before. */
function stepped(sums: Sums, atRisk: number, cause: number, competing: number): { sums: Sums; certain: boolean } {
  const events = cause + competing;
  const competed = sums.competed || competing > 0;
  const certain = atRisk === events && !competed;
  const rise = certain ? 1 - sums.incidence : (sums.survival * cause) / atRisk;
  return { sums: withTerms({ ...moved(sums, rise), competed }, atRisk, cause, events), certain };
}

/** The cumulative incidence of the cause among `subjects`, taken as one group, at each time with an event of any cause. */
export function cumulativeIncidence(subjects: readonly CompetingSubject[]): IncidenceStep[] {
  const state = { sums: { survival: 1, incidence: 0, competed: false, g: 0, l: 0, q: 0, h: 0, t: 0, b: 0 } };
  const oneGroup = subjects.map((subject) => ({ ...subject, group: 0 }));
  return competingSteps(oneGroup, 1).map(({ time, atRisk: [atRisk = 0], cause: [cause = 0], competing: [competing = 0] }) => {
    const { sums, certain } = stepped(state.sums, atRisk, cause, competing);
    state.sums = sums;
    const variance = certain ? 0 : sums.q + sums.b - 2 * sums.t;
    const [lower, upper] = bounds(sums.incidence, variance);
    return { time, atRisk, events: cause, competing, incidence: sums.incidence, variance, lower, upper };
  });
}
