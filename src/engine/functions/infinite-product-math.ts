/**
 * NPRODUCT's rule: an infinite product as mpmath's nprod takes it, through the sum of the factors'
 * logarithms (accelerated by infiniteSum), with their signs counted apart; a finite product factor by
 * factor, its exponent carried apart so that a partial product past the number range does not end it. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { normalised, plainValue, type ScaledNumber } from "./scaledNumber";
import { rangeIndex, termCount } from "./decimal-range-math";
import { infiniteSum, MAX_FINITE_TERMS, TERMS_READ, type Term } from "./series-acceleration-math";
import type { Read } from "./table-args";

// Between these |f| − 1 is exact (Sterbenz), so log1p keeps the digits Math.log would round away near 1;
// outside them log1p of a rounded |f| − 1 loses what Math.log keeps.
const NEAR_ONE_BELOW = 0.5;
const NEAR_ONE_ABOVE = 2;

/** log |f|, to the digits |f| has. */
export function logMagnitude(value: number): number {
  const magnitude = Math.abs(value);
  return magnitude >= NEAR_ONE_BELOW && magnitude <= NEAR_ONE_ABOVE ? Math.log1p(magnitude - 1) : Math.log(magnitude);
}

interface Seen {
  read: number;
  negatives: number;
  lateNegative: boolean;
  zero: boolean;
  erred: boolean;
}

/** A factor sequence read as log-terms log|f(k)|, noting how many factors were negative, whether one was
 *  in the second half of those read (then the sign never settles), whether one was 0, and whether one
 *  answered an error. */
function logTerms(factor: Term): { term: Term; seen: Seen } {
  const seen: Seen = { read: 0, negatives: 0, lateNegative: false, zero: false, erred: false };
  const term: Term = (k) => {
    const value = factor(k);
    seen.read += 1;
    if (isSpreadsheetErrorValue(value)) {
      seen.erred = true;
      return value;
    }
    if (value < 0) seen.negatives += 1;
    if (value < 0 && seen.read > TERMS_READ / 2) seen.lateNegative = true;
    if (value === 0) seen.zero = true;
    return value === 0 ? 0 : logMagnitude(value);
  };
  return { term, seen };
}

/** The product from the sum of the log-terms. A factor of 0 makes every partial product 0, so the product
 *  is 0 even where the other factors' logarithms do not settle; an error a factor answers still wins. */
function productOf(logSum: Read<number>, seen: Seen): Read<number> {
  if (isSpreadsheetErrorValue(logSum)) return seen.zero && logSum === NUM_ERROR && !seen.erred ? 0 : logSum;
  if (seen.zero) return 0;
  if (seen.lateNegative) return NUM_ERROR;
  const magnitude = Math.exp(logSum);
  if (!Number.isFinite(magnitude)) return NUM_ERROR;
  return seen.negatives % 2 === 0 ? magnitude : -magnitude;
}

/** Π f(k) for k = start, start+1, …, or #NUM! when its log-sum or its sign does not settle. */
export function infiniteProduct(factor: Term, start: number): Read<number> {
  const { term, seen } = logTerms(factor);
  return productOf(infiniteSum(term, start), seen);
}

const bothSeen = (up: Seen, down: Seen): Seen => ({
  read: up.read + down.read,
  negatives: up.negatives + down.negatives,
  lateNegative: up.lateNegative || down.lateNegative,
  zero: up.zero || down.zero,
  erred: up.erred || down.erred,
});

/** Π f(k) for every whole k, its two halves' log-sums added before the exponential, so neither half's
 *  product passing the number range ends it; a 0 in either half makes it 0, unless a factor answers an error. */
export function twoSidedProduct(factor: Term): Read<number> {
  const up = logTerms(factor);
  const down = logTerms((k) => factor(-1 - k));
  const [upward, downward] = [infiniteSum(up.term, 0), infiniteSum(down.term, 0)];
  const seen = bothSeen(up.seen, down.seen);
  const factorError = [upward, downward].find((half) => isSpreadsheetErrorValue(half) && half !== NUM_ERROR);
  if (factorError !== undefined) return factorError;
  if (isSpreadsheetErrorValue(upward)) return productOf(upward, seen);
  return productOf(isSpreadsheetErrorValue(downward) ? downward : upward + downward, seen);
}

/** Π f(k) for k = start … end, multiplied factor by factor; #NUM! past MAX_FINITE_TERMS factors. */
export function finiteProduct(factor: Term, start: number, end: number): Read<number> {
  const count = termCount(start, end);
  if (count > MAX_FINITE_TERMS) return NUM_ERROR;
  const state: { product: ScaledNumber } = { product: { mantissa: 1, exponent: 0 } };
  const index = rangeIndex(start);
  for (let k = 0; k < count; k += 1) {
    const value = factor(index(k));
    if (isSpreadsheetErrorValue(value)) return value;
    const scaled = normalised({ mantissa: value, exponent: 0 });
    state.product = normalised({ mantissa: state.product.mantissa * scaled.mantissa, exponent: state.product.exponent + scaled.exponent });
  }
  const product = plainValue(state.product);
  return Number.isFinite(product) ? product : NUM_ERROR;
}
