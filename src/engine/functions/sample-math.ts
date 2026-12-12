/**
 * SAMPLE's rules, as pandas' `DataFrame.sample(n, frac, replace, random_state)`: how many rows, and
 * which, drawn as `np.random.RandomState(seed).choice(rows, size, replace)` draws them.
 */

import { fitsInSheet } from "../cellArray";
import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { boundedIndex, mersenneTwister } from "./mt19937";

/** numpy's seeds: whole numbers from 0 to 2^32 - 1. */
export const MAX_SEED = 2 ** 32 - 1;

/** Python's `round`: to the nearest whole number, a tie to the even one. */
export function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  const rest = value - floor;
  if (rest !== 1 / 2) return Math.round(value);
  return floor % 2 === 0 ? floor : floor + 1;
}

/** How many rows pandas draws from `rows`: a whole n_or_frac is n, another is frac, the size
 *  `round(frac * rows)`. Negative, more than the rows without replacement (n, or frac above 1), or no
 *  rows to draw from, is #NUM!, where pandas and numpy raise. */
export function sampleSize(nOrFrac: number, rows: number, replace: boolean): number | SpreadsheetError {
  if (!Number.isFinite(nOrFrac) || nOrFrac < 0) return NUM_ERROR;
  const isCount = Number.isInteger(nOrFrac);
  if (!isCount && nOrFrac > 1 && !replace) return NUM_ERROR;
  const size = isCount ? nOrFrac : roundHalfEven(nOrFrac * rows);
  if (size > 0 && rows === 0) return NUM_ERROR;
  return size > rows && !replace ? NUM_ERROR : size;
}

/** numpy's legacy permutation of 0..count-1: Fisher-Yates from the last place down. */
export function permutation(count: number, nextWord: () => number): number[] {
  const order = Array.from({ length: count }, (_place, at) => at);
  Array.from({ length: Math.max(count - 1, 0) }, (_step, at) => count - 1 - at).forEach((place) => {
    const other = boundedIndex(nextWord, place);
    [order[place], order[other]] = [order[other] ?? other, order[place] ?? place];
  });
  return order;
}

/** The 0-based rows pandas draws, in its order: a permutation's first `size` without replacement,
 *  `size` independent indexes with it. */
export function sampledRows(rows: number, size: number, replace: boolean, seed: number): number[] {
  const nextWord = mersenneTwister(seed);
  if (replace) return Array.from({ length: size }, () => boundedIndex(nextWord, rows - 1));
  return permutation(rows, nextWord).slice(0, size);
}

/** Whether a sample of `size` rows of `width` cells, below a header when there is one, fits on the sheet. */
export const sampleFits = (size: number, width: number, hasHeader: boolean): boolean => fitsInSheet(size + (hasHeader ? 1 : 0), width);

/** A seed as SAMPLE reads it: truncated, from 0 to 2^32 - 1, else #NUM!. */
export function sampleSeed(value: number): number | SpreadsheetError {
  const seed = Math.trunc(value);
  return seed >= 0 && seed <= MAX_SEED ? seed : NUM_ERROR;
}
