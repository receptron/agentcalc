/**
 * DWT, IDWT, WAVEDEC and WAVEREC: PyWavelets 1.10.0's one-dimensional discrete wavelet transform in mode
 * "symmetric" (the series mirrored about its ends, each end sample repeated). Pure.
 */

import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { DECOMPOSITION_LOW_PASS, type WaveletName } from "./wavelet-filters";

export interface WaveletFilters {
  decLow: readonly number[];
  decHigh: readonly number[];
  recLow: readonly number[];
  recHigh: readonly number[];
}

export interface WaveletPair {
  approximation: number[];
  detail: number[];
}

/** The four filters, built from the decomposition low-pass one as pywt builds them (a quadrature mirror). */
export function waveletFilters(name: WaveletName): WaveletFilters {
  const decLow = DECOMPOSITION_LOW_PASS[name];
  const recLow = decLow.toReversed();
  const decHigh = recLow.map((value, k) => (k % 2 === 0 ? -value : value));
  return { decLow, decHigh, recLow, recHigh: decHigh.toReversed() };
}

/** values[i] with the series mirrored about both ends, as often as the index needs. */
function symmetricAt(values: readonly number[], index: number): number {
  const period = 2 * values.length;
  const folded = ((index % period) + period) % period;
  return values[folded < values.length ? folded : period - 1 - folded] ?? 0;
}

/** One output of filtering the mirrored series and keeping every second point, as pywt's downsampling convolution. */
const filteredAt = (values: readonly number[], filter: readonly number[], at: number): number =>
  filter.reduce((sum, weight, j) => sum + weight * symmetricAt(values, 2 * at + 1 - j), 0);

/** The length of each half: ⌊(n + F − 1)/2⌋. */
export const dwtLength = (count: number, filterLength: number): number => Math.floor((count + filterLength - 1) / 2);

/** pywt.dwt(values, name, "symmetric") on a series of at least one value. */
export function dwt(values: readonly number[], name: WaveletName): WaveletPair {
  const { decLow, decHigh } = waveletFilters(name);
  const length = dwtLength(values.length, decLow.length);
  return {
    approximation: Array.from({ length }, (_, at) => filteredAt(values, decLow, at)),
    detail: Array.from({ length }, (_, at) => filteredAt(values, decHigh, at)),
  };
}

/** The length IDWT answers from halves of `count`: 2·count − F + 2. */
export const idwtLength = (count: number, filterLength: number): number => 2 * count - filterLength + 2;

/** One point of one upsampled half filtered by its reconstruction filter, offset by F − 2 as pywt trims. */
function upsampledAt(coefficients: readonly number[], filter: readonly number[], at: number): number {
  const full = at + filter.length - 2;
  return filter.reduce((sum, tap, j) => {
    const doubled = full - j;
    return doubled < 0 || doubled % 2 !== 0 ? sum : sum + tap * (coefficients[doubled / 2] ?? 0);
  }, 0);
}

/** The approximation's part plus the detail's, each summed apart as pywt sums them. */
const reconstructedAt = (pair: WaveletPair, filters: WaveletFilters, at: number): number =>
  upsampledAt(pair.approximation, filters.recLow, at) + upsampledAt(pair.detail, filters.recHigh, at);

/** pywt.idwt(approximation, detail, name, "symmetric"): #N/A for halves of different lengths, #NUM! for
 *  halves too short for the filter (2·count − F + 2 ≤ 0), where pywt raises. */
export function idwt(pair: WaveletPair, name: WaveletName): number[] | SpreadsheetError {
  const filters = waveletFilters(name);
  const count = pair.approximation.length;
  const length = idwtLength(count, filters.recLow.length);
  if (pair.detail.length !== count) return NA_ERROR;
  if (length <= 0) return NUM_ERROR;
  return Array.from({ length }, (_, at) => reconstructedAt(pair, filters, at));
}

/** pywt.dwt_max_level: ⌊log₂(n/(F − 1))⌋, 0 when n < F − 1. */
export function maxLevel(count: number, filterLength: number): number {
  return count < filterLength - 1 ? 0 : Math.floor(Math.log2(count / (filterLength - 1)));
}

/** pywt.wavedec: [cA_level, cD_level, …, cD_1] after `level` transforms of the approximation. */
export function wavedec(values: readonly number[], name: WaveletName, level: number): number[][] {
  const pairs = Array.from({ length: level }).reduce<WaveletPair[]>((done) => {
    done.push(dwt(done.at(-1)?.approximation ?? values, name));
    return done;
  }, []);
  return [pairs.at(-1)?.approximation ?? [...values], ...pairs.map((pair) => pair.detail).toReversed()];
}

/** pywt.waverec: each detail in turn, the approximation trimmed by one where it is one longer; #N/A where
 *  the lengths still differ and #NUM! where a pair is too short, as pywt raises there. */
export function waverec(coefficients: readonly (readonly number[])[], name: WaveletName): number[] | SpreadsheetError {
  const [first, ...details] = coefficients;
  if (first === undefined) return NA_ERROR;
  return details.reduce<number[] | SpreadsheetError>(
    (approximation, detail) => {
      if (isSpreadsheetErrorValue(approximation)) return approximation;
      const trimmed = approximation.length === detail.length + 1 ? approximation.slice(0, -1) : approximation;
      return idwt({ approximation: trimmed, detail: [...detail] }, name);
    },
    [...first],
  );
}
