/**
 * The season's length FORECAST.ETS detects in a series one step apart. The series is prepared in
 * etsSeries.ts and fitted in etsHoltWinters.ts.
 */

import { lagProducts } from "./fft-math";
import { sampleMean } from "./sampleMean";

export const MAX_SEASONALITY = 8760;
const SIGNIFICANT_CORRELATION_Z = 1.96;
const MIN_SEASON = 2;
// The transform's rounding is far below this, so two lags equal in exact arithmetic compare equal.
const CORRELATION_RESOLUTION = 1e12;

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
const mean = sampleMean;

/** The values less their least-squares line over 0, 1, 2, …. */
function detrended(values: readonly number[]): number[] {
  const indexMean = (values.length - 1) / 2;
  const valueMean = mean(values);
  const spread = sum(values.map((_, index) => (index - indexMean) ** 2));
  const slope = sum(values.map((value, index) => (index - indexMean) * (value - valueMean))) / spread;
  return values.map((value, index) => value - valueMean - slope * (index - indexMean));
}

/** The season's length: the lag from 2 to half the length (at most 8760) whose autocorrelation, with
 *  the trend line removed, is the highest local peak above 1.96/√n; 0 when there is none. */
export function detectedSeasonality(values: readonly number[]): number {
  const longest = Math.min(Math.floor(values.length / 2), MAX_SEASONALITY);
  const products = lagProducts(detrended(values), longest + 1);
  const spread = products[0] ?? 0;
  const correlation = (lag: number): number => (spread > 0 ? Math.round(((products[lag] ?? 0) / spread) * CORRELATION_RESOLUTION) / CORRELATION_RESOLUTION : 0);
  const threshold = SIGNIFICANT_CORRELATION_Z / Math.sqrt(values.length);
  const lags = Array.from({ length: Math.max(longest - 1, 0) }, (_, index) => index + MIN_SEASON);
  const peaks = lags.filter((lag) => correlation(lag) > threshold && correlation(lag) >= correlation(lag - 1) && correlation(lag) >= correlation(lag + 1));
  return peaks.reduce((best, lag) => (best === 0 || correlation(lag) > correlation(best) ? lag : best), 0);
}
