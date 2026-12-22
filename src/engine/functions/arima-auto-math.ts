/**
 * ARIMA.AUTO's search, as R forecast's `auto.arima` (and statsforecast's AutoARIMA) runs it stepwise (Hyndman and
 * Khandakar): fit the start models, then from the best so far try its neighbours in a fixed order, moving to the
 * first that lowers the criterion, until none does or the model budget is spent. The differencing is chosen first:
 * d by repeated KPSS tests, as pmdarima's `ndiffs`, and D by the seasonal strength of an STL decomposition, as
 * forecast's `nsdiffs(test = "seas")`. The fits and tests are injected. Pure.
 */

/** A candidate's free orders: p, q, P, Q, and whether it carries a constant (a mean, or a drift once differenced). */
export interface AutoOrders {
  p: number;
  q: number;
  seasonalP: number;
  seasonalQ: number;
  constant: boolean;
}

/** The search's bounds: whether there is a season, whether a constant may be tried, and the largest orders. */
export interface SearchBounds {
  seasonal: boolean;
  constantAllowed: boolean;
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
/** pmdarima's `ndiffs` and `auto_arima`'s `max_d`. */
export const MAX_D = 2;
/** forecast's `seas.heuristic` threshold: a seasonal strength past it calls for one seasonal difference. */
export const SEASONAL_STRENGTH_LIMIT = 0.64;
/** The level of the KPSS test that decides d. */
export const KPSS_ALPHA = 0.05;

const sameOrders = (a: AutoOrders, b: AutoOrders): boolean =>
  a.p === b.p && a.q === b.q && a.seasonalP === b.seasonalP && a.seasonalQ === b.seasonalQ && a.constant === b.constant;

const withinBounds = (orders: AutoOrders, bounds: SearchBounds): boolean =>
  orders.p >= 0 &&
  orders.p <= MAX_P &&
  orders.q >= 0 &&
  orders.q <= MAX_Q &&
  orders.seasonalP >= 0 &&
  orders.seasonalP <= (bounds.seasonal ? MAX_SEASONAL_P : 0) &&
  orders.seasonalQ >= 0 &&
  orders.seasonalQ <= (bounds.seasonal ? MAX_SEASONAL_Q : 0) &&
  (bounds.constantAllowed || !orders.constant);

const orders = (p: number, q: number, seasonalP: number, seasonalQ: number, constant: boolean): AutoOrders => ({
  p,
  q,
  seasonalP,
  seasonalQ,
  constant,
});

/** auto.arima's start models: (2,2)(1,1), (0,0)(0,0), (1,0)(1,0), (0,1)(0,1), each with the constant where allowed,
 *  then (0,0)(0,0) without it; the seasonal orders 0 without a season. */
export function startModels(bounds: SearchBounds): AutoOrders[] {
  const season = bounds.seasonal ? 1 : 0;
  const constant = bounds.constantAllowed;
  const starts = [orders(2, 2, season, season, constant), orders(0, 0, 0, 0, constant), orders(1, 0, season, 0, constant), orders(0, 1, 0, season, constant)];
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

const better = (visit: Visit, best: Visit | undefined): boolean =>
  visit.criterion !== null && (best?.criterion === null || best === undefined || visit.criterion < best.criterion);

/** The stepwise search: every model fitted, in order, and the best (undefined when no fit succeeded). */
export function stepwiseSearch(bounds: SearchBounds, criterionOf: (orders: AutoOrders) => number | null): { visits: Visit[]; best: Visit | undefined } {
  const visits: Visit[] = [];
  const state: { best: Visit | undefined } = { best: undefined };
  const tryModel = (candidate: AutoOrders): boolean => {
    if (visits.length >= MAX_MODELS || visits.some((visit) => sameOrders(visit.orders, candidate))) return false;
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
  return { visits, best: state.best };
}

/** The series differenced once: each point less the one before. */
export const differenced = (values: readonly number[]): number[] => values.slice(1).map((value, at) => value - (values[at] ?? 0));

const isConstant = (values: readonly number[]): boolean => values.every((value) => value === values[0]);

/** pmdarima's `ndiffs`: difference while a KPSS test rejects level stationarity at KPSS_ALPHA, at most MAX_D times;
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

/** forecast's seasonal strength, max(0, min(1, 1 − var(remainder)/var(season + remainder))), from the parts. */
export function seasonalStrength(seasonal: readonly number[], remainder: readonly number[]): number {
  const variance = (values: readonly number[]): number => {
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    return values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
  };
  const strength = 1 - variance(remainder) / variance(seasonal.map((value, at) => value + (remainder[at] ?? 0)));
  return Number.isNaN(strength) ? 0 : Math.max(0, Math.min(1, strength));
}
