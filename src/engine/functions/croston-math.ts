/**
 * CROSTON: intermittent-demand forecasts as statsforecast's CrostonClassic, CrostonSBA, CrostonOptimized, TSB
 * and ADIDA compute them, ported from its ses.cpp and models.py. Each is a flat forecast: one value for every
 * step ahead. Pure.
 */

import { roundHalfEven } from "./sample-math";

export const CROSTON_METHODS = ["classic", "sba", "optimized", "tsb", "adida"] as const;
export type CrostonMethod = (typeof CROSTON_METHODS)[number];
/** The methods whose smoothing is chosen by golden-section search rather than given. */
export const OPTIMIZED_METHODS: readonly CrostonMethod[] = ["optimized", "adida"];

/** The smoothing of demand sizes and of intervals (TSB: of the demand probability). */
export interface CrostonSmoothing {
  demand: number;
  interval: number;
}

const GOLDEN_RATIO = (Math.sqrt(5) + 1) / 2;
const GOLDEN_TOLERANCE = 1e-12;
const OPTIMIZED_LOWER = 0.1;
const OPTIMIZED_UPPER = 0.3;
const SBA_SHARE = 0.5;

/** Simple exponential smoothing's one-step forecast, the level started at the first point (ses_forecast). */
export function sesForecast(values: readonly number[], alpha: number): number {
  const first = values[0] ?? 0;
  if (values.length === 1) return first;
  return values.reduce((level, value) => alpha * value + (1 - alpha) * level, first);
}

/** The sum of squared one-step errors of smoothing at alpha (ses_sse). */
function sesSse(alpha: number, values: readonly number[]): number {
  const state = { forecast: values[0] ?? 0, sse: 0 };
  values.slice(1).forEach((value, at) => {
    state.forecast = alpha * (values[at] ?? 0) + (1 - alpha) * state.forecast;
    const error = value - state.forecast;
    state.sse += error * error;
  });
  return state.sse;
}

/** The alpha in [0.1, 0.3] golden-section search settles on for the least sse (golden_section_ses). */
export function goldenSectionAlpha(values: readonly number[]): number {
  const s = { a: OPTIMIZED_LOWER, b: OPTIMIZED_UPPER, c: 0, d: 0, fc: 0, fd: 0 };
  s.c = s.b - (s.b - s.a) / GOLDEN_RATIO;
  s.d = s.a + (s.b - s.a) / GOLDEN_RATIO;
  s.fc = sesSse(s.c, values);
  s.fd = sesSse(s.d, values);
  while (Math.abs(s.b - s.a) >= GOLDEN_TOLERANCE && (s.fc < s.fd || s.fd < s.fc)) {
    if (s.fc < s.fd) {
      [s.b, s.d, s.fd] = [s.d, s.c, s.fc];
      s.c = s.b - (s.b - s.a) / GOLDEN_RATIO;
      s.fc = sesSse(s.c, values);
    } else {
      [s.a, s.c, s.fc] = [s.c, s.d, s.fd];
      s.d = s.a + (s.b - s.a) / GOLDEN_RATIO;
      s.fd = sesSse(s.d, values);
    }
  }
  return (s.b + s.a) / 2;
}

const optimizedForecast = (values: readonly number[]): number => sesForecast(values, goldenSectionAlpha(values));

/** The gaps between demands: the first demand's position from 1, then the distance from each demand to the next. */
export function demandIntervals(values: readonly number[]): number[] {
  const positions = values.flatMap((value, at) => (value !== 0 ? [at + 1] : []));
  return positions.map((position, at) => position - (positions[at - 1] ?? 0));
}

type Smoother = (series: readonly number[]) => number;

/** Demand size over interval, each smoothed by its smoother; a 0 interval leaves the size as it is. */
function crostonRatio(values: readonly number[], smoothSize: Smoother, smoothInterval: Smoother): number {
  const interval = smoothInterval(demandIntervals(values));
  const size = smoothSize(values.filter((value) => value > 0));
  return interval !== 0 ? size / interval : size;
}

/** TSB: the smoothed demand probability times the smoothed demand size. */
function teunterSyntetosBabai(values: readonly number[], smoothing: CrostonSmoothing): number {
  const probability = sesForecast(
    values.map((value) => (value !== 0 ? 1 : 0)),
    smoothing.interval,
  );
  return (
    probability *
    sesForecast(
      values.filter((value) => value > 0),
      smoothing.demand,
    )
  );
}

/** The optimized smoothing of the sums of `level`-point chunks counted back from the end (chunk_forecast). */
function chunkForecast(values: readonly number[], level: number): number {
  const lost = values.length % level;
  const chunks = (values.length - lost) / level;
  if (chunks < 1) return values[values.length - 1] ?? 0;
  const sums = Array.from({ length: chunks }, (_, chunk) =>
    values.slice(lost + chunk * level, lost + (chunk + 1) * level).reduce((sum, value) => sum + value, 0),
  );
  return chunks === 1 ? (sums[0] ?? 0) : optimizedForecast(sums);
}

/** ADIDA: the series summed over chunks as long as its mean demand interval, forecast, and shared out again. */
function adida(values: readonly number[]): number {
  const intervals = demandIntervals(values);
  const level = roundHalfEven(intervals.reduce((sum, value) => sum + value, 0) / intervals.length);
  return chunkForecast(values, level) / level;
}

/** CROSTON's flat forecast of a series of demands at or above 0; a series without demand forecasts 0 (statsforecast's
 *  naive last value for Croston's methods, zeros for TSB and ADIDA). SBA scales classic by 1 − α/2, α the interval's. */
export function crostonForecast(values: readonly number[], method: CrostonMethod, smoothing: CrostonSmoothing): number {
  if (values.every((value) => value === 0)) return 0;
  if (method === "tsb") return teunterSyntetosBabai(values, smoothing);
  if (method === "adida") return adida(values);
  if (method === "optimized") return crostonRatio(values, optimizedForecast, optimizedForecast);
  const classic = crostonRatio(
    values,
    (sizes) => sesForecast(sizes, smoothing.demand),
    (intervals) => sesForecast(intervals, smoothing.interval),
  );
  return method === "sba" ? classic * (1 - SBA_SHARE * smoothing.interval) : classic;
}
