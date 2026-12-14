/**
 * NSUM's rule: the sum of an infinite series from its first terms, by convergence acceleration of the
 * partial sums Sₙ. Two transforms are tried, and an estimate is accepted once successive orders agree:
 * - Levin's u-transform (Levin 1973; Smith & Ford, SIAM J. Numer. Anal. 16, 1979; Weniger, Comput. Phys.
 *   Rep. 10, 1989, §7), with remainder estimates ωₙ = (n + 1)·aₙ, taken from a fixed start with its order
 *   rising: it settles alternating series and those whose terms fall as a power of k;
 * - Wynn's ε-algorithm (Wynn 1956), the Shanks transformation, over the last partial sums, for alternating
 *   and geometric-like series.
 * A series whose terms do not shrink, or that neither transform settles, is #NUM!, never a partial sum. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { Read } from "./table-args";

/** A term of the series at an index, or the error the function answers there. */
export type Term = (k: number) => Read<number>;

// How many terms are read, and the highest Levin order: past about 30 the transform's alternating weights
// cancel away the digits a double holds.
export const TERMS_READ = 64;
const MAX_LEVIN_ORDER = 30;
const MIN_LEVIN_ORDER = 3;
// Successive Levin orders must agree this closely, relative to the sum; double precision leaves the
// transform about ten digits on a slowly converging series.
const LEVIN_AGREEMENT = 2e-9;
const LEVIN_SETTLING = 30;
// Wynn's window of partial sums, the windows compared, and their agreement.
const WYNN_WINDOW = 15;
const WYNN_ENDS = [TERMS_READ - 2, TERMS_READ - 1, TERMS_READ];
const WYNN_AGREEMENT = 1e-12;
// A finite range longer than this is not summed term by term.
export const MAX_FINITE_TERMS = 1_000_000;

function binomial(n: number, k: number): number {
  return Array.from({ length: k }).reduce<number>((product, _, i) => (product * (n - i)) / (i + 1), 1);
}

/** Levin's u-transform of order k from partial sum n, β = 1. */
export function levin(sums: readonly number[], terms: readonly number[], n: number, k: number): number {
  const parts = Array.from({ length: k + 1 }, (_, j) => {
    const sign = j % 2 === 0 ? 1 : -1;
    const weight = (sign * binomial(k, j) * ((n + j + 1) / (n + k + 1)) ** (k - 1)) / ((n + j + 1) * (terms[n + j] ?? Number.NaN));
    return { top: weight * (sums[n + j] ?? Number.NaN), bottom: weight };
  });
  return parts.reduce((sum, part) => sum + part.top, 0) / parts.reduce((sum, part) => sum + part.bottom, 0);
}

/** Wynn's ε-algorithm over a window of partial sums: the deepest even column's last finite estimate. */
export function wynn(window: readonly number[]): number {
  const state = { previous: window.map(() => 0), current: [...window], best: Number.NaN };
  for (let column = 1; state.current.length > 1; column += 1) {
    const next = state.current.slice(1).map((value, i) => (state.previous[i + 1] ?? 0) + 1 / (value - (state.current[i] ?? 0)));
    if (!next.every(Number.isFinite)) break;
    [state.previous, state.current] = [state.current, next];
    if (column % 2 === 0) state.best = next.at(-1) ?? state.best;
  }
  return state.best;
}

const agree = (a: number, b: number, tolerance: number): boolean => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tolerance * Math.abs(a);

/** The Levin estimate at the lowest order that agrees with the order below within LEVIN_AGREEMENT, that one
 *  itself having nearly settled (within LEVIN_SETTLING times as much). The lowest such order is taken because
 *  past the best order the estimates scatter, and two of them can meet by chance. */
function levinSum(sums: readonly number[], terms: readonly number[]): number | undefined {
  const start = terms.findLastIndex((value) => value === 0) + 1;
  const highest = Math.min(MAX_LEVIN_ORDER, terms.length - 1 - start);
  const estimates = Array.from({ length: Math.max(highest + 1, 0) }, (_, k) => levin(sums, terms, start, k));
  const settledAt = estimates.findIndex(
    (value, k) =>
      k >= MIN_LEVIN_ORDER &&
      agree(value, estimates[k - 1] ?? Number.NaN, LEVIN_AGREEMENT) &&
      agree(value, estimates[k - 2] ?? Number.NaN, LEVIN_AGREEMENT * LEVIN_SETTLING),
  );
  return settledAt < 0 ? undefined : estimates[settledAt];
}

/** Wynn's estimate when the windows ending at WYNN_ENDS agree. */
function wynnSum(sums: readonly number[]): number | undefined {
  const [first = Number.NaN, ...rest] = WYNN_ENDS.map((end) => wynn(sums.slice(Math.max(0, end - WYNN_WINDOW), end)));
  return rest.every((value) => agree(value, first, WYNN_AGREEMENT)) ? rest.at(-1) : undefined;
}

interface ReadTerms {
  terms: number[];
  sums: number[];
}

/** The terms a(start), a(start+1), … and their partial sums, `count` of them, or the first error. */
function readTerms(term: Term, start: number, count: number): ReadTerms | SpreadsheetError {
  const read: ReadTerms = { terms: [], sums: [] };
  for (let k = 0; k < count; k += 1) {
    const value = term(start + k);
    if (isSpreadsheetErrorValue(value)) return value;
    if (!Number.isFinite(value)) return NUM_ERROR;
    read.terms.push(value);
    read.sums.push((read.sums.at(-1) ?? 0) + value);
  }
  return read;
}

/** The largest |term| among terms[from … to). */
const largest = (terms: readonly number[], from: number, to: number): number =>
  terms.slice(from, to).reduce((most, value) => Math.max(most, Math.abs(value)), 0);

const QUARTER = TERMS_READ / 4;

/** Whether the terms shrink: the second half's largest below the first half's, and the last quarter's
 *  below the third's, so a series that settles early and then stops shrinking is not taken as settled. */
function shrinks(terms: readonly number[]): boolean {
  const half = TERMS_READ / 2;
  return (
    largest(terms, half, TERMS_READ) < largest(terms, 0, half) && largest(terms, TERMS_READ - QUARTER, TERMS_READ) < largest(terms, half, TERMS_READ - QUARTER)
  );
}

/** Whether an estimate lies where the unread terms can take the sum: past the last partial sum on the
 *  side of the second half's terms when they all share a sign, to the rounding the transforms leave. Levin's transform of a divergent
 *  positive series such as Σ k^−0.9 settles on its analytic continuation, a negative number. */
function onTheTailsSide(estimate: number, terms: readonly number[], sums: readonly number[]): boolean {
  const tail = terms.slice(TERMS_READ / 2);
  const last = sums.at(-1) ?? 0;
  const slack = LEVIN_AGREEMENT * Math.abs(last);
  if (tail.every((value) => value >= 0)) return estimate >= last - slack;
  if (tail.every((value) => value <= 0)) return estimate <= last + slack;
  return true;
}

/** Σ a(k) for k = start, start+1, …, or #NUM! when it does not settle. */
export function infiniteSum(term: Term, start: number): Read<number> {
  const read = readTerms(term, start, TERMS_READ);
  if (isSpreadsheetErrorValue(read)) return read;
  const { terms, sums } = read;
  if (largest(terms, TERMS_READ / 2, TERMS_READ) === 0) return sums.at(-1) ?? 0;
  if (!shrinks(terms)) return NUM_ERROR;
  const estimate = levinSum(sums, terms) ?? wynnSum(sums);
  return estimate !== undefined && onTheTailsSide(estimate, terms, sums) ? estimate : NUM_ERROR;
}

/** How many of start, start + 1, … are at most end, counted on start + n itself so that a rounded
 *  end − start (4.1 − 1.1 is 2.9999999999999996) does not drop the last term. */
export function termCount(start: number, end: number): number {
  const estimate = Math.max(Math.floor(end - start), -1);
  if (start + (estimate + 1) <= end) return estimate + 2;
  return start + estimate <= end ? estimate + 1 : Math.max(estimate, 0);
}

/** Σ a(k) for k = start, start+1, … up to end; #NUM! past MAX_FINITE_TERMS terms. */
export function finiteSum(term: Term, start: number, end: number): Read<number> {
  const count = termCount(start, end);
  if (count > MAX_FINITE_TERMS) return NUM_ERROR;
  const read = readTerms(term, start, count);
  return isSpreadsheetErrorValue(read) ? read : (read.sums.at(-1) ?? 0);
}
