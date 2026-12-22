/**
 * ARIMA.AUTO's search, as R forecast's `auto.arima` (and statsforecast's AutoARIMA) runs it stepwise (Hyndman and
 * Khandakar): fit the start models, then from the best so far try its neighbours in a fixed order, moving to the
 * first that lowers the criterion, until none does or the model budget is spent. The differencing is chosen first:
 * d by repeated KPSS tests, as forecast's `ndiffs`, and D by the seasonal strength of an STL decomposition, as
 * forecast's `nsdiffs(test = "seas")`. The fits and tests are injected. Pure.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { polynomialRoots } from "./polynomial-math";

/** A candidate's free orders: p, q, P, Q, and whether it carries a constant (a mean, or a drift once differenced). */
export interface AutoOrders {
  p: number;
  q: number;
  seasonalP: number;
  seasonalQ: number;
  constant: boolean;
}

/** The search's bounds: the largest orders and whether a constant may be tried, with the series' length. */
export interface SearchBounds {
  maxP: number;
  maxQ: number;
  maxSeasonalP: number;
  maxSeasonalQ: number;
  constantAllowed: boolean;
  points: number;
}

/** Each model tried, in order, with its criterion (null where the fit failed). */
export interface Visit {
  orders: AutoOrders;
  criterion: number | null;
}

export const MAX_P = 5;
export const MAX_Q = 5;
export const MAX_SEASONAL_P = 2;
export const MAX_SEASONAL_Q = 2;
/** auto.arima's `nmodels`: the most models a stepwise search fits. */
export const MAX_MODELS = 94;
/** forecast's `ndiffs` and auto.arima's `max.d`. */
export const MAX_D = 2;
/** forecast's `seas.heuristic` threshold: a seasonal strength past it calls for one seasonal difference. */
export const SEASONAL_STRENGTH_LIMIT = 0.64;
/** The level of the KPSS test that decides d. */
export const KPSS_ALPHA = 0.05;
// auto.arima caps each order at a third of the points (of the seasons, for P and Q).
const ORDER_SHARE = 3;
// Below this many points auto.arima starts from (1,1)(0,0) at most.
const SHORT_SERIES = 10;
const START = { p: 2, q: 2, seasonalP: 1, seasonalQ: 1 };
const SHORT_START = { p: 1, q: 1, seasonalP: 0, seasonalQ: 0 };

/** auto.arima's bounds for a series of `points` with season `period` (1 for none): p, q ≤ 5 and P, Q ≤ 2, each at
 *  most a third of the points (of the seasons), and p, q below the period where P, Q may be tried. */
export function searchBounds(points: number, period: number, constantAllowed: boolean): SearchBounds {
  const third = Math.floor(points / ORDER_SHARE);
  const seasonThird = period > 1 ? Math.floor(points / ORDER_SHARE / period) : 0;
  const [maxSeasonalP, maxSeasonalQ] = [Math.min(MAX_SEASONAL_P, seasonThird), Math.min(MAX_SEASONAL_Q, seasonThird)];
  const maxP = Math.min(MAX_P, third, maxSeasonalP > 0 ? period - 1 : MAX_P);
  const maxQ = Math.min(MAX_Q, third, maxSeasonalQ > 0 ? period - 1 : MAX_Q);
  return { maxP, maxQ, maxSeasonalP, maxSeasonalQ, constantAllowed, points };
}

const sameOrders = (a: AutoOrders, b: AutoOrders): boolean =>
  a.p === b.p && a.q === b.q && a.seasonalP === b.seasonalP && a.seasonalQ === b.seasonalQ && a.constant === b.constant;

const withinBounds = (candidate: AutoOrders, bounds: SearchBounds): boolean =>
  candidate.p >= 0 &&
  candidate.p <= bounds.maxP &&
  candidate.q >= 0 &&
  candidate.q <= bounds.maxQ &&
  candidate.seasonalP >= 0 &&
  candidate.seasonalP <= bounds.maxSeasonalP &&
  candidate.seasonalQ >= 0 &&
  candidate.seasonalQ <= bounds.maxSeasonalQ &&
  (bounds.constantAllowed || !candidate.constant);

const orders = (p: number, q: number, seasonalP: number, seasonalQ: number, constant: boolean): AutoOrders => ({
  p,
  q,
  seasonalP,
  seasonalQ,
  constant,
});

const one = (allowed: boolean): number => (allowed ? 1 : 0);

/** auto.arima's first model: (2,2)(1,1), or (1,1)(0,0) for a short series, clamped to the bounds. */
function firstModel(bounds: SearchBounds): AutoOrders {
  const start = bounds.points < SHORT_SERIES ? SHORT_START : START;
  const { maxP, maxQ, maxSeasonalP, maxSeasonalQ, constantAllowed } = bounds;
  return orders(
    Math.min(start.p, maxP),
    Math.min(start.q, maxQ),
    Math.min(start.seasonalP, maxSeasonalP),
    Math.min(start.seasonalQ, maxSeasonalQ),
    constantAllowed,
  );
}

/** auto.arima's start models: the first model, the null model, an AR(1)·SAR(1) and an MA(1)·SMA(1) (each order 1
 *  only where the bounds allow it, and left out where none does), each with the constant where allowed, then the
 *  null model without it. */
export function startModels(bounds: SearchBounds): AutoOrders[] {
  const { maxP, maxQ, maxSeasonalP, maxSeasonalQ, constantAllowed: constant } = bounds;
  const autoregressive = maxP > 0 || maxSeasonalP > 0 ? [orders(one(maxP > 0), 0, one(maxSeasonalP > 0), 0, constant)] : [];
  const movingAverage = maxQ > 0 || maxSeasonalQ > 0 ? [orders(0, one(maxQ > 0), 0, one(maxSeasonalQ > 0), constant)] : [];
  const starts = [firstModel(bounds), orders(0, 0, 0, 0, constant), ...autoregressive, ...movingAverage];
  return constant ? [...starts, orders(0, 0, 0, 0, false)] : starts;
}

/** The neighbours of `best` in auto.arima's order: P and Q one down or up, alone then together, then p and q the
 *  same way, then the constant toggled; each within the bounds. */
export function neighbours(best: AutoOrders, bounds: SearchBounds): AutoOrders[] {
  const { p, q, seasonalP: sp, seasonalQ: sq, constant: c } = best;
  const steps: [number, number][] = [
    [-1, 0],
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ];
  const seasonal = steps.map(([dp, dq]) => orders(p, q, sp + dp, sq + dq, c));
  const plain = steps.map(([dp, dq]) => orders(p + dp, q + dq, sp, sq, c));
  return [...seasonal, ...plain, orders(p, q, sp, sq, !c)].filter((candidate) => withinBounds(candidate, bounds));
}

// myarima's screen: a model with an AR or MA root this close to the unit circle is not chosen.
const LEAST_ROOT_MODULUS = 1.01;
// myarima drops trailing lag coefficients this small before taking the roots.
const NEGLIGIBLE_COEFFICIENT = 1e-8;

/** The smallest root modulus of 1 + Σ cᵢzⁱ, trailing negligible terms dropped; null where the roots cannot be taken. */
function leastRootModulus(lags: readonly number[]): number | null {
  const last = lags.findLastIndex((value) => Math.abs(value) > NEGLIGIBLE_COEFFICIENT);
  if (last < 0) return Number.POSITIVE_INFINITY;
  const roots = polynomialRoots([1, ...lags.slice(0, last + 1)]);
  return isSpreadsheetErrorValue(roots) ? null : Math.min(...roots.map(({ re, im }) => Math.hypot(re, im)));
}

/** forecast's myarima: whether a fit's multiplied-out AR polynomial 1 − Σ rᵢzⁱ or MA polynomial 1 + Σ mᵢzⁱ has a
 *  root within LEAST_ROOT_MODULUS of the origin, or roots that cannot be taken; such a model is never chosen. */
export function nearUnitRoot(ar: readonly number[], ma: readonly number[]): boolean {
  const moduli = [leastRootModulus(ar.map((value) => -value)), leastRootModulus(ma)];
  return moduli.some((modulus) => modulus === null || modulus < LEAST_ROOT_MODULUS);
}

const better = (visit: Visit, best: Visit | undefined): boolean =>
  visit.criterion !== null && (best?.criterion === null || best === undefined || visit.criterion < best.criterion);

/** The stepwise search: every model fitted, in order, the best (undefined when no fit succeeded), and whether it
 *  stopped because `exhausted` said the work allowed was spent, before fitting a model. */
export function stepwiseSearch(
  bounds: SearchBounds,
  criterionOf: (orders: AutoOrders) => number | null,
  exhausted: () => boolean = () => false,
): { visits: Visit[]; best: Visit | undefined; stopped: boolean } {
  const visits: Visit[] = [];
  const state: { best: Visit | undefined; stopped: boolean } = { best: undefined, stopped: false };
  const tryModel = (candidate: AutoOrders): boolean => {
    if (state.stopped || visits.length >= MAX_MODELS || visits.some((visit) => sameOrders(visit.orders, candidate))) return false;
    state.stopped = exhausted();
    if (state.stopped) return false;
    const visit = { orders: candidate, criterion: criterionOf(candidate) };
    visits.push(visit);
    if (!better(visit, state.best)) return false;
    state.best = visit;
    return true;
  };
  startModels(bounds).forEach(tryModel);
  const moved = (): boolean => state.best !== undefined && neighbours(state.best.orders, bounds).some(tryModel);
  const search = (): void => {
    if (visits.length < MAX_MODELS && moved()) search();
  };
  search();
  return { visits, best: state.best, stopped: state.stopped };
}

/** The series differenced once: each point less the one before. */
export const differenced = (values: readonly number[]): number[] => values.slice(1).map((value, at) => value - (values[at] ?? 0));

// R's all.equal tolerance, which forecast's is.constant compares against.
const CONSTANT_TOLERANCE = Math.sqrt(Number.EPSILON);

/** A candidate's criterion (null where it cannot be chosen) and the work its fit took. */
export interface Measured {
  criterion: number | null;
  work: number;
}

/** stepwiseSearch under a work budget over all its fits: no fit starts once the budget is spent, and a search whose
 *  fits spent it, by the last fit too, is stopped. */
export function budgetedSearch(bounds: SearchBounds, measure: (orders: AutoOrders) => Measured, budget: number) {
  const work = { total: 0 };
  const criterionOf = (orders: AutoOrders): number | null => {
    const measured = measure(orders);
    work.total += measured.work;
    return measured.criterion;
  };
  const search = stepwiseSearch(bounds, criterionOf, () => work.total > budget);
  return { ...search, stopped: search.stopped || work.total > budget };
}

/** forecast's is.constant: R's all.equal of the series against its first value. */
export function isConstant(values: readonly number[]): boolean {
  const first = values[0] ?? 0;
  // all.equal leaves out the points already equal (countEQ = FALSE) before taking either mean.
  const differing = values.filter((value) => value !== first);
  if (differing.length === 0) return true;
  // Both means are taken in units of the largest magnitude, so no difference, term or sum can overflow.
  const unit = differing.reduce((largest, value) => Math.max(largest, Math.abs(value)), Math.abs(first));
  const meanOf = (term: (value: number) => number): number => differing.reduce((sum, value) => sum + term(value / unit), 0) / differing.length;
  const gap = meanOf((scaled) => Math.abs(scaled - first / unit));
  const scale = meanOf(Math.abs);
  return scale * unit > CONSTANT_TOLERANCE ? gap / scale <= CONSTANT_TOLERANCE : gap * unit <= CONSTANT_TOLERANCE;
}

/** forecast's `ndiffs`: difference while a KPSS test rejects level stationarity at KPSS_ALPHA, at most MAX_D times;
 *  a constant series needs no more, and a test that cannot be taken stops the count (one back when it is not the
 *  first). */
export function differencesNeeded(values: readonly number[], kpssPValue: (series: readonly number[]) => number | null): number {
  if (isConstant(values)) return 0;
  const first = kpssPValue(values);
  if (first === null) return 0;
  const walk = { series: [...values], d: 0, pvalue: first };
  while (walk.pvalue < KPSS_ALPHA && walk.d < MAX_D) {
    walk.d += 1;
    walk.series = differenced(walk.series);
    if (isConstant(walk.series)) return walk.d;
    const next = kpssPValue(walk.series);
    if (next === null) return walk.d - 1;
    walk.pvalue = next;
  }
  return walk.d;
}

/** forecast's `nsdiffs(test = "seas")` within auto.arima: no seasonal difference without a period, for a series of
 *  at most two periods or for a constant one; else one where the seasonal strength passes SEASONAL_STRENGTH_LIMIT. */
export function seasonalDifferencesNeeded(values: readonly number[], period: number, strengthOf: (series: readonly number[]) => number): number {
  if (period < 2 || values.length <= 2 * period || isConstant(values)) return 0;
  return strengthOf(values) > SEASONAL_STRENGTH_LIMIT ? 1 : 0;
}

/** forecast's seasonal strength, max(0, min(1, 1 − var(remainder)/var(season + remainder))), from the parts. */
export function seasonalStrength(seasonal: readonly number[], remainder: readonly number[]): number {
  const variance = (values: readonly number[]): number => {
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    return values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
  };
  const strength = 1 - variance(remainder) / variance(seasonal.map((value, at) => value + (remainder[at] ?? 0)));
  return Number.isNaN(strength) ? 0 : Math.max(0, Math.min(1, strength));
}
