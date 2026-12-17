/**
 * scipy.signal.resample_poly(x, up, down, window=, padtype="constant"): the series upsampled, low-pass
 * filtered and downsampled, with the filter's delay taken off so the output lines up with the input.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { firwin } from "./fir-design-math";
import { upfirdnSamples } from "./upfirdn-math";
import type { WindowChoice } from "./window-math";

/** resample_poly's filter reaches ten periods of the faster rate either side, a "reasonable cutoff" for the sinc. */
const HALF_LENGTH_PER_RATE = 10;

/** A rate scipy takes as an exact integer: past 2^53 a double cannot hold its neighbours, so q − 1 would round to q. */
export const isWholeRate = (value: number): boolean => Number.isSafeInteger(value) && value >= 1;

/** resample_poly's output length: ⌈n·up/down⌉. */
const outputLength = (inputs: number, up: number, down: number): number => Math.floor((inputs * up + down - 1) / down);

/** The series resampled by up/down (already in lowest terms) through `taps`, whose centre is at `halfLength`:
 *  #NUM! for more than `limit` values, before any filtering. */
export function resampledThrough(
  x: readonly number[],
  up: number,
  down: number,
  taps: readonly number[],
  halfLength: number,
  limit: number,
): number[] | SpreadsheetError {
  if (up === 1 && down === 1) return [...x];
  const length = outputLength(x.length, up, down);
  if (length > limit) return NUM_ERROR;
  const prePad = down - (halfLength % down);
  const scaled = taps.map((tap) => tap * up);
  return upfirdnSamples(scaled, x, { up, down }, Math.floor((halfLength + prePad) / down), length, prePad);
}

/** up/down is 1/1 in lowest terms: scipy hands the series back before it reads the window. */
export const isIdentityRate = (up: number, down: number): boolean => isWholeRate(up) && up === down;

/** Euclid on whole numbers: `%` of two doubles is exact, so this divisor is exact at any size, where Excel's
 *  GCD rounds to 15 digits first. */
export const exactCommonDivisor = (a: number, b: number): number => (b === 0 ? a : exactCommonDivisor(b, a % b));

/** up/down in lowest terms, or #NUM! unless both are whole rates. */
function lowestTerms(up: number, down: number): [number, number] | SpreadsheetError {
  if (!isWholeRate(up) || !isWholeRate(down)) return NUM_ERROR;
  const divisor = exactCommonDivisor(up, down);
  return [up / divisor, down / divisor];
}

/** RESAMPLE.POLY: the filter is firwin(2·10·max(up, down) + 1, 1/max(up, down), window), as scipy designs it. */
export function resamplePoly(x: readonly number[], upAsked: number, downAsked: number, window: WindowChoice, limit: number): number[] | SpreadsheetError {
  const terms = lowestTerms(upAsked, downAsked);
  if (isSpreadsheetErrorValue(terms)) return terms;
  const [up, down] = terms;
  if (up === 1 && down === 1) return [...x];
  const rate = Math.max(up, down);
  const halfLength = HALF_LENGTH_PER_RATE * rate;
  const taps = firwin(2 * halfLength + 1, [1 / rate], window, true);
  return isSpreadsheetErrorValue(taps) ? taps : resampledThrough(x, up, down, taps, halfLength, limit);
}
