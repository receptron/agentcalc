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
import { scaledBy, scaleExponent } from "./pairScale";
import { rangeIndex, termCount } from "./decimal-range-math";
import { exactPartialSums } from "./exact-sum-math";
import { overflowingSum, sumAtCommonExponent } from "./scaled-sum-math";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";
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
// How closely the estimate from the second half must settle and agree with the one from the first.
const LATE_AGREEMENT = 1e-6;
// How closely the two Levin estimates must agree: the documented accuracy for a polynomial factor, as an early
// estimate can settle off (k·cos(0.0013k)·0.946^k by 1.5E-6) within LATE_AGREEMENT of the late one.
const CONFIRMATION_AGREEMENT = 1e-7;
// Wynn's window of partial sums, the windows compared, and their agreement.
const WYNN_WINDOW = 15;
const WYNN_ENDS = [TERMS_READ - 2, TERMS_READ - 1, TERMS_READ];
// Wynn's windows must agree to this fraction of what they add past the half-way partial sum: a tighter test sends
// two nearly equal ratios (Σ cos(0.003k)·0.91^k, windows a billionth apart on that) to Levin, which settles 7.7E-7 off.
const WYNN_AGREEMENT = 1e-9;
// The rounding Wynn's windows may differ by beside the half-way partial sum: a few units in its last place,
// well below the 64 additions' worst case, so a divergent tail a large early part carries still shows.
const WYNN_ROUNDING = 16 * Number.EPSILON;
// A finite range longer than this is not summed term by term.
export const MAX_FINITE_TERMS = 1_000_000;

function binomial(n: number, k: number): number {
  return Array.from({ length: k }).reduce<number>((product, _, i) => (product * (n - i)) / (i + 1), 1);
}

/** Levin's u-transform of order k from partial sum n, its remainder modelled in powers of 1/(n + β). */
export function levin(sums: readonly number[], terms: readonly number[], n: number, k: number, beta = 1): number {
  const parts = Array.from({ length: k + 1 }, (_, j) => {
    const sign = j % 2 === 0 ? 1 : -1;
    const weight = (sign * binomial(k, j) * ((n + j + beta) / (n + k + beta)) ** (k - 1)) / ((n + j + beta) * (terms[n + j] ?? Number.NaN));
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

/** The Levin estimate from `start` at the lowest order that agrees with the order below within `tolerance`,
 *  that one itself having nearly settled (within LEVIN_SETTLING times as much). The lowest such order is
 *  taken because past the best order the estimates scatter, and two of them can meet by chance. */
function levinFrom(sums: readonly number[], terms: readonly number[], start: number, tolerance: number, beta: number): number | undefined {
  const highest = Math.min(MAX_LEVIN_ORDER, terms.length - 1 - start);
  const estimates = Array.from({ length: Math.max(highest + 1, 0) }, (_, k) => levin(sums, terms, start, k, beta));
  const settledAt = estimates.findIndex(
    (value, k) =>
      k >= MIN_LEVIN_ORDER &&
      agree(value, estimates[k - 1] ?? Number.NaN, tolerance) &&
      agree(value, estimates[k - 2] ?? Number.NaN, tolerance * LEVIN_SETTLING),
  );
  return settledAt < 0 ? undefined : estimates[settledAt];
}

/** Wynn's estimate where its windows agree to WYNN_AGREEMENT, a test far stricter than Levin's on the sum (and exact for a
 *  geometric tail, which Levin's holds only to about 3E-8 when its ratio is near 1); else Levin's estimate from
 *  the first nonzero term, confirmed by the one from the second half: a low
 *  order reads only the first terms, so a series that changes after them would be settled early. Started
 *  that late the transform holds fewer digits, so the confirmation settles to LATE_AGREEMENT and must agree to CONFIRMATION_AGREEMENT.
 *  The second half's transform alone is never the answer: unconfirmed, it can
 *  settle well away from the sum. The confirming estimate must lie on the tail's side too (onTheTailsSide). Levin's weights divide by the terms, so a 0 after the first nonzero term
 *  (a sign change landing on an index) leaves only Wynn's. */
function acceleratedSum(sums: readonly number[], terms: readonly number[], beta: number): number | undefined {
  const start = terms.findIndex((value) => value !== 0);
  const wynnEstimate = wynnSum(sums);
  if (wynnEstimate !== undefined || terms.findLastIndex((value) => value === 0) > start) return wynnEstimate;
  const early = levinFrom(sums, terms, start, LEVIN_AGREEMENT, beta);
  const late = levinFrom(sums, terms, Math.max(start, TERMS_READ / 2), LATE_AGREEMENT, beta);
  return early !== undefined && late !== undefined && agree(early, late, CONFIRMATION_AGREEMENT) && onTheTailsSide(late, terms, sums) ? early : undefined;
}

/** Wynn's estimate when the windows ending at WYNN_ENDS agree, judged against what they add past the half-way
 *  partial sum (plus its rounding), not against the whole sum: a large early part (8E9·0.3^k beside 1/k) would
 *  otherwise hide windows that disagree about a divergent tail. */
function wynnSum(sums: readonly number[]): number | undefined {
  const [first = Number.NaN, ...rest] = WYNN_ENDS.map((end) => wynn(sums.slice(Math.max(0, end - WYNN_WINDOW), end)));
  const halfway = sums[TERMS_READ / 2 - 1] ?? 0;
  const settled = (value: number): boolean => {
    const [gap, past] = [Math.abs(value - first), Math.abs(value - halfway)];
    return (
      Number.isFinite(gap) &&
      Number.isFinite(past) &&
      gap <= WYNN_AGREEMENT * past + WYNN_ROUNDING * Math.abs(halfway) &&
      gap <= WYNN_AGREEMENT * Math.abs(value)
    );
  };
  return rest.every(settled) ? rest.at(-1) : undefined;
}

/** The terms a(start), a(start+1), …, `count` of them, or the first error. */
function readTerms(term: Term, start: number, count: number): number[] | SpreadsheetError {
  const terms: number[] = [];
  const index = rangeIndex(start);
  for (let k = 0; k < count; k += 1) {
    const value = term(index(k));
    if (isSpreadsheetErrorValue(value)) return value;
    if (!Number.isFinite(value)) return NUM_ERROR;
    terms.push(value);
  }
  return terms;
}

/** The largest |term| among terms[from … to). */
const largest = (terms: readonly number[], from: number, to: number): number =>
  terms.slice(from, to).reduce((most, value) => Math.max(most, Math.abs(value)), 0);

const QUARTER = TERMS_READ / 4;
// Later terms this small beside the sum (a thousandth of its last digit) can no longer move it.
const NEGLIGIBLE = Number.EPSILON / 1000;
// How far an estimate may fall short of the last partial sum: the rounding of TERMS_READ additions.
const ROUNDING_SLACK = TERMS_READ * Number.EPSILON;

// How much the last quarter's largest term must fall below the third's: terms that change less than this
// over 16 indices leave the transforms dividing by differences rounded to a few digits (as (1 − 2^−47)^k does).
const LEAST_SHRINK = 1e-5;

// The last quarter is read in blocks this long, whose largest terms must not rise.
const BLOCK = 4;
const BLOCKS = QUARTER / BLOCK;

/** Whether the largest term of each block of the last quarter is no larger than the block's before: a
 *  polynomial factor that has passed its root and grows again (k − 57.5)⁵·0.95^k is caught here. */
function envelopeFalls(terms: readonly number[]): boolean {
  const blockStart = (block: number): number => TERMS_READ - QUARTER + BLOCK * block;
  return Array.from({ length: BLOCKS - 1 }, (_, i) => i + 1).every(
    (block) => largest(terms, blockStart(block), blockStart(block) + BLOCK) <= largest(terms, blockStart(block - 1), blockStart(block)),
  );
}

/** Whether the terms shrink: the second half's largest below the first half's, and the last quarter's
 *  below the third's by LEAST_SHRINK, so a series that settles early and then stops shrinking, or that
 *  shrinks too slowly to extrapolate, is not taken as settled. */
function shrinks(terms: readonly number[]): boolean {
  const half = TERMS_READ / 2;
  const lastQuarter = largest(terms, TERMS_READ - QUARTER, TERMS_READ);
  return (
    envelopeFalls(terms) &&
    largest(terms, half, TERMS_READ) < largest(terms, 0, half) &&
    lastQuarter < (1 - LEAST_SHRINK) * largest(terms, half, TERMS_READ - QUARTER)
  );
}

// How far, relative, a term ratio may step against the others' direction: their rounding, well below any real turn.
const RATIO_NOISE = 1e-9;
// Where the rates are read from: two terms before the second half, so a jump at its first index has a ratio on each side.
const RATES_FROM = TERMS_READ / 2 - 2;

/** Whether the nonzero terms, of one sign or of signs that alternate from one to the next, change by a ratio that
 *  only rises or only falls (a power law, a geometric part, their sums and products). A rate that jumps back, as
 *  0.98^(k − MOD(k, 22)/2), or a 0 that recurs, as 0.99^k·SIGN(MOD(k, 22)), shows a pattern the transforms read
 *  from one stretch of it and extrapolate wrongly. Terms that change sign otherwise are judged elsewhere. */
export function ratesSteady(terms: readonly number[]): boolean {
  const nonzero = terms.filter((value) => value !== 0);
  const ratios = nonzero.slice(1).map((value, i) => value / (nonzero[i] ?? 1));
  if (!(ratios.every((ratio) => ratio > 0) || ratios.every((ratio) => ratio < 0))) return true;
  const steps = ratios.slice(1).map((ratio, i) => (ratio - (ratios[i] ?? 0)) / ratio);
  return steps.every((step) => step >= -RATIO_NOISE) || steps.every((step) => step <= RATIO_NOISE);
}

/** Whether the last quarter's terms are all 0: the series has ended (IF(k <= 40, 1, 0)) or its terms have underflowed. */
const endsInZeros = (terms: readonly number[]): boolean => largest(terms, TERMS_READ - QUARTER, TERMS_READ) === 0;

// How many of the last ratios must not fall for the remainder bound: a power law emerging from a geometric part
// beside it can dip once early in the last quarter.
const RISING_RATIOS = 8;
// How far below the remainder bound an estimate may fall: the bound is from rounded ratios.
const FLOOR_MARGIN = 1e-6;
// How far, of the estimate, an estimate may miss the remainder floor: a transform's own error (3E-14 of Σ 0.75^k,
// whose floor is its exact remainder); 1E-10 let divergent 1/k + c·q^k with a large c through.
const FLOOR_TOLERANCE = 1e-12;

/** The least the unread terms can add, in size, when the last RISING_RATIOS term ratios ρ never fall (log-convex
 *  terms, as a power of k or a power law beside a geometric term): later ratios are at least the last ρ, so
 *  the remainder is at least |a|·ρ/(1 − ρ). 0 where the ratios fall (k^p·r^k) and nothing is bounded. */
function remainderFloor(tail: readonly number[]): number {
  const sizes = tail.map(Math.abs);
  const ratios = sizes
    .slice(1)
    .map((size, i) => size / (sizes[i] ?? 1))
    .slice(-RISING_RATIOS);
  const rising = ratios.every((ratio, i) => i === 0 || ratio >= (ratios[i - 1] ?? 0));
  const ratio = ratios.at(-1) ?? 1;
  if (!rising || !(ratio > 0 && ratio < 1)) return 0;
  return (((sizes.at(-1) ?? 0) * ratio) / (1 - ratio)) * (1 - FLOOR_MARGIN);
}

/** Whether an estimate lies where the unread terms can take the sum: past the last partial sum on the side
 *  of the last quarter's terms when they all share a sign (a sign change earlier, as in 1/k² − 0.3·0.84^k, does not lift it),
 *  by at least remainderFloor; terms there that change sign other than at every step (a polynomial factor's root) are refused,
 *  to the rounding of the sums read (ROUNDING_SLACK). Levin's transform of a divergent positive series such as Σ k^−0.9
 *  settles on its analytic continuation, below 0, and one that misses a power-law tail beside a large geometric part
 *  (1/k² + 4100·0.78^k) stops short of the remainder floor. */
function onTheTailsSide(estimate: number, terms: readonly number[], sums: readonly number[]): boolean {
  const tail = terms.slice(TERMS_READ - QUARTER);
  const last = sums.at(-1) ?? 0;
  const slack = ROUNDING_SLACK * Math.abs(last);
  const floor = Math.max(0, remainderFloor(tail) - FLOOR_TOLERANCE * Math.abs(estimate));
  if (tail.every((value) => value >= 0)) return estimate >= last + floor - slack;
  if (tail.every((value) => value <= 0)) return estimate <= last - floor + slack;
  return tail.every((value, i) => i === 0 || Math.sign(value) === -Math.sign(tail[i - 1] ?? 0));
}

// How much of an estimate the rounding of the partial sums may be: a tenth of the 1E-8 the sums are held to.
const CANCELLATION_LIMIT = 1e-9;

/** Whether the partial sums are so much larger than the estimate (terms that cancel, as k^18·(−0.573)^k) that
 *  their rounding alone, a unit in the last place of the largest, is more than CANCELLATION_LIMIT of it. */
const lostToCancellation = (estimate: number, sums: readonly number[]): boolean =>
  sums.reduce((most, sum) => Math.max(most, Math.abs(sum)), 0) * Number.EPSILON > CANCELLATION_LIMIT * Math.abs(estimate);

/** The sum of TERMS_READ terms scaled near 1: the last partial sum when the last quarter's terms are 0 (flushed, as 1E-295·0.5^k) or, shrinking,
 *  too small to move it (or have stopped moving it over the last BLOCK partial sums); else an accelerated estimate where their rates are steady (ratesSteady); #NUM! when the terms do not shrink or nothing settles. */
function settledSum(terms: readonly number[], beta: number): Read<number> {
  const sums = exactPartialSums(terms);
  const last = sums.at(-1) ?? 0;
  const tail = largest(terms, TERMS_READ / 2, TERMS_READ);
  if (endsInZeros(terms)) return last;
  if (!shrinks(terms)) return NUM_ERROR;
  if (tail <= NEGLIGIBLE * Math.abs(last)) return last;
  if (terms.slice(-BLOCK).every((value) => value !== 0) && sums.slice(TERMS_READ - BLOCK).every((sum) => sum === last)) return last;
  const estimate = ratesSteady(terms.slice(RATES_FROM)) ? acceleratedSum(sums, terms, beta) : undefined;
  return estimate !== undefined && !lostToCancellation(estimate, sums) && onTheTailsSide(estimate, terms, sums) ? estimate : NUM_ERROR;
}

/** `rule` of the terms as a scaled number: the terms as they are while their sum stays finite and they are
 *  not all tiny (so a small residual of terms that cancel is kept), else multiplied by a power of two that
 *  brings the largest near 1, which is exact, with that power carried apart. A sum that overflows stays
 *  infinite, so its total tells whether a partial sum did; a rule whose answer overflows though the terms'
 *  sum did not (a limit past the largest number) is tried again on the scaled terms. */
function overScaled(terms: readonly number[], rule: (scaled: readonly number[]) => Read<number>): Read<ScaledNumber> {
  const fitting = scaleExponent(terms);
  const exponent = fitting < 0 || !Number.isFinite(terms.reduce((sum, value) => sum + value, 0)) ? fitting : 0;
  const attempt = (by: number): Read<ScaledNumber> => {
    const sum = rule(scaledBy(terms, by));
    return isSpreadsheetErrorValue(sum) ? sum : { mantissa: sum, exponent: by };
  };
  const first = attempt(exponent);
  const overflowed = isSpreadsheetErrorValue(first) || !Number.isFinite(first.mantissa);
  return overflowed && exponent !== fitting ? attempt(fitting) : first;
}

/** A scaled sum as a number, #NUM! past the largest. */
function plainSum(scaled: Read<ScaledNumber>): Read<number> {
  if (isSpreadsheetErrorValue(scaled)) return scaled;
  const answer = timesPowerOfTwo(scaled.mantissa, scaled.exponent);
  return Number.isFinite(answer) ? answer : NUM_ERROR;
}

/** Σ a(k) for k = start, start+1, …, scaled, or #NUM! when it does not settle. The terms are judged to shrink as read, before a
 *  scaling that could flush a growing tail to 0. Levin's β is the first index
 *  from 1 up, so a power-law tail such as 1/k² read from k = 376 is modelled in powers of 1/k, as it is. */
function scaledInfiniteSum(term: Term, start: number): Read<ScaledNumber> {
  const terms = readTerms(term, start, TERMS_READ);
  if (isSpreadsheetErrorValue(terms)) return terms;
  if (!endsInZeros(terms) && !shrinks(terms)) return NUM_ERROR;
  const beta = Math.max(1, start);
  return overScaled(terms, (scaled) => settledSum(scaled, beta));
}

/** Σ a(k) for k = start, start+1, …, or #NUM! when it does not settle. */
export const infiniteSum = (term: Term, start: number): Read<number> => plainSum(scaledInfiniteSum(term, start));

/** Σ a(k) for every whole k, upward from 0 and downward from −1, the halves added at a common exponent; an
 *  error a term answers in either half is passed on before #NUM! from the other. */
export function twoSidedSum(term: Term): Read<number> {
  const [upward, downward] = [scaledInfiniteSum(term, 0), scaledInfiniteSum((k) => term(-1 - k), 0)];
  const termError = [upward, downward].find((half) => isSpreadsheetErrorValue(half) && half !== NUM_ERROR);
  if (termError !== undefined && isSpreadsheetErrorValue(termError)) return termError;
  if (isSpreadsheetErrorValue(upward)) return upward;
  if (isSpreadsheetErrorValue(downward)) return downward;
  const answer = sumAtCommonExponent([upward, downward]);
  return Number.isFinite(answer) ? answer : NUM_ERROR;
}

// Every whole number up to this is a double; past it an index plus 1 can be the index itself.
const LAST_EXACT_INDEX = 2 ** 53;

/** Whether a finite end can be stepped by 1. */
export const isSteppable = (end: number): boolean => Math.abs(end) === Infinity || Math.abs(end) <= LAST_EXACT_INDEX;

/** Σ a(k) for k = start, start+1, … up to end; #NUM! past MAX_FINITE_TERMS terms. */
export function finiteSum(term: Term, start: number, end: number): Read<number> {
  const count = termCount(start, end);
  if (count > MAX_FINITE_TERMS) return NUM_ERROR;
  const terms = readTerms(term, start, count);
  if (isSpreadsheetErrorValue(terms)) return terms;
  const sum = overflowingSum(terms);
  return Number.isFinite(sum) ? sum : NUM_ERROR;
}
