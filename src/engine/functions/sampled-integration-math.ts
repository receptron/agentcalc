/**
 * SIMPSON and CUMTRAPZ over sampled points, as scipy.integrate's `simpson` (with the 1.11+ rule for an
 * even count of samples: Simpson over all but the last interval, Cartwright's correction for that one)
 * and `cumulative_trapezoid(…, initial=0)` compute them. Positions left out are the points' indices. Pure.
 */

import { finiteOrNum, NA_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

const indices = (length: number): number[] => Array.from({ length }, (_, index) => index);
const at = (values: readonly number[], index: number): number => values[index] ?? 0;
/** a / b, or 0 where b is 0, as scipy's apply_where(b != 0, …, fill_value=0). */
const share = (a: number, b: number): number => (b === 0 ? 0 : a / b);

/** scipy's _basic_simpson: Simpson's rule over each pair of intervals starting at an even point below `stop`. */
function pairedSimpson(y: readonly number[], h: readonly number[], stop: number): number {
  return Array.from({ length: Math.max(0, Math.ceil(stop / 2)) }, (_, k) => 2 * k).reduce((sum, i) => {
    const [h0, h1] = [at(h, i), at(h, i + 1)];
    const [hsum, ratio] = [h0 + h1, share(h0, h1)];
    const term = (hsum / 6) * (at(y, i) * (2 - share(1, ratio)) + at(y, i + 1) * (hsum * share(hsum, h0 * h1)) + at(y, i + 2) * (2 - ratio));
    return sum + term;
  }, 0);
}

/** Cartwright's correction for the last interval after Simpson over the rest: α·y₋₁ + β·y₋₂ − η·y₋₃. */
function lastInterval(y: readonly number[], h: readonly number[]): number {
  const n = y.length;
  const [h0, h1] = [at(h, n - 3), at(h, n - 2)];
  const alpha = share(2 * h1 ** 2 + 3 * h0 * h1, 6 * (h1 + h0));
  const beta = share(h1 ** 2 + 3 * h0 * h1, 6 * h0);
  const eta = share(h1 ** 3, 6 * h0 * (h0 + h1));
  return alpha * at(y, n - 1) + beta * at(y, n - 2) - eta * at(y, n - 3);
}

/** SIMPSON: Simpson's rule over `positions`; one point is 0, two the trapezoid; another length than the values is #N/A. */
export function simpsonArea(y: readonly number[], positions: readonly number[] = indices(y.length)): number | SpreadsheetError {
  if (positions.length !== y.length) return NA_ERROR;
  const h = positions.slice(1).map((position, index) => position - at(positions, index));
  const n = y.length;
  if (n === 2) return finiteOrNum(0.5 * at(h, 0) * (at(y, 0) + at(y, 1)));
  if (n % 2 === 1) return finiteOrNum(pairedSimpson(y, h, n - 2));
  return finiteOrNum(pairedSimpson(y, h, n - 3) + lastInterval(y, h));
}

/** CUMTRAPZ: the running trapezoidal area, 0 at the first point; another length than the values is #N/A, a
 *  sum past the largest number #NUM!. */
export function cumulativeTrapezoid(y: readonly number[], positions: readonly number[] = indices(y.length)): number[] | SpreadsheetError {
  if (positions.length !== y.length) return NA_ERROR;
  const steps = y.slice(1).map((value, i) => ((at(positions, i + 1) - at(positions, i)) * (at(y, i) + value)) / 2);
  const total = { value: 0 };
  const running = [0, ...steps.map((step) => (total.value += step))];
  return running.every(Number.isFinite) ? running : NUM_ERROR;
}
