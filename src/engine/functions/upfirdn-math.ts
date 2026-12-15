/**
 * scipy.signal.upfirdn with zeros beyond the series (mode "constant", cval 0): the series upsampled by `up`
 * (up − 1 zeros after each value), filtered by the taps, and every `down`-th sample of that kept.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

/** Multiply-adds past this would hang the sheet: an explicit FIR order can ask for taps without bound. */
export const MAX_UPFIRDN_PRODUCTS = 100_000_000;

/** Upsample by `up`, keep every `down`-th sample. */
export interface RateChange {
  up: number;
  down: number;
}

/** Output sample `k` of the taps behind `delay` zeros (never built): Σ taps[k·down − delay − i·up] · x[i], over
 *  the i where that tap exists, oldest value first as scipy adds. */
export function upfirdnAt(taps: readonly number[], x: readonly number[], rate: RateChange, k: number, delay = 0): number {
  const { position, first, terms } = termsAt(taps.length, x.length, rate, k, delay);
  return Array.from({ length: terms }, (_, offset) => first + offset).reduce((sum, i) => sum + (x[i] ?? 0) * (taps[position - i * rate.up] ?? 0), 0);
}

/** Where sample `k`'s sum starts in x and how many products it takes. */
function termsAt(tapCount: number, inputs: number, { up, down }: RateChange, k: number, delay: number): { position: number; first: number; terms: number } {
  const position = k * down - delay;
  const first = Math.max(0, Math.ceil((position - tapCount + 1) / up));
  const last = Math.min(inputs - 1, Math.floor(position / up));
  return { position, first, terms: Math.max(0, last - first + 1) };
}

/** `count` samples of upfirdn(taps, x, up, down) from sample `start` on; #NUM! past MAX_UPFIRDN_PRODUCTS
 *  products, counted before any is taken. */
export function upfirdnSamples(
  taps: readonly number[],
  x: readonly number[],
  rate: RateChange,
  start: number,
  count: number,
  delay = 0,
): number[] | SpreadsheetError {
  const products = Array.from({ length: count }, (_, k) => termsAt(taps.length, x.length, rate, start + k, delay).terms).reduce((sum, terms) => sum + terms, 0);
  if (products > MAX_UPFIRDN_PRODUCTS) return NUM_ERROR;
  return Array.from({ length: count }, (_, k) => upfirdnAt(taps, x, rate, start + k, delay));
}
