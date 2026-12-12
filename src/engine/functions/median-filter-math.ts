/**
 * MEDFILT: scipy.signal.medfilt over one series, each point the median of the kernel_size points around
 * it, zeros standing in beyond either end (ndimage's constant mode), as scipy pads. Pure.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

/** medfilt(x, kernel): an odd kernel of at least 1 point, #NUM! for any other, as scipy refuses it; a
 *  kernel longer than the series is allowed. From 2n + 1 points on, zeros fill more than half of every
 *  window, so the answer no longer changes and the kernel is cut there. */
export function medianFiltered(x: readonly number[], kernel: number): number[] | SpreadsheetError {
  if (!Number.isInteger(kernel) || kernel < 1 || kernel % 2 === 0) return NUM_ERROR;
  const span = Math.min(kernel, 2 * x.length + 1);
  const half = (span - 1) / 2;
  return x.map((_, i) => {
    const window = Array.from({ length: span }, (__, k) => x[i - half + k] ?? 0).toSorted((a, b) => a - b);
    return window[half] ?? 0;
  });
}
