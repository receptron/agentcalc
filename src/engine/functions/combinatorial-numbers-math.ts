/**
 * STIRLING2, BELL and CATALAN: sympy's `stirling(n, k)`, `bell(n)` and `catalan(n)`, computed exactly.
 * An answer past 2^53, where a double stops holding every whole number, is #NUM!, as is a negative
 * argument. Pure.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { combinations, wholePart } from "./integer-math";

const LARGEST_EXACT = 2n ** 53n;
const LARGEST_EXACT_NUMBER = 2 ** 53;
// k^(n−k) is compared in logarithms; past the bound by this much it is certainly past it, and nearer the exact count decides.
const LOG_MARGIN_BITS = 1;

const exactAnswer = (count: bigint): number | SpreadsheetError => (count > LARGEST_EXACT ? NUM_ERROR : Number(count));

/** S(m, m − e) for e = 0…d at m = n, a row of the triangle at a time: S(m, j) = j·S(m−1, j) + S(m−1, j−1). */
function stirlingBand(n: number, d: number): bigint {
  const start: bigint[] = Array.from({ length: d + 1 }, (_, e) => (e === 0 ? 1n : 0n));
  const last = Array.from({ length: n }, (_, row) => row + 1).reduce<bigint[]>(
    (band, m) => band.map((same, e) => (e === 0 ? 1n : BigInt(Math.max(m - e, 0)) * (band[e - 1] ?? 0n) + same)),
    start,
  );
  return last[d] ?? 0n;
}

/** S(n, k) when 2 ≤ k < n: past 2^53 when k^(n−k) or C(n, n−k+1) is, each a count of some of the partitions. */
function largeStirling(n: number, k: number): number | SpreadsheetError {
  const d = n - k;
  if (d === 1) return exactAnswer((BigInt(n) * BigInt(n - 1)) / 2n);
  if (d * Math.log2(k) > Math.log2(LARGEST_EXACT_NUMBER) + LOG_MARGIN_BITS) return NUM_ERROR;
  const lowerBound = combinations(n, d + 1);
  if (typeof lowerBound !== "number" || lowerBound > LARGEST_EXACT_NUMBER) return NUM_ERROR;
  return exactAnswer(stirlingBand(n, d));
}

/** STIRLING2: the ways to split n things into k non-empty groups; k past n is 0. */
export function stirling2(nValue: number, kValue: number): number | SpreadsheetError {
  const [n, k] = [wholePart(nValue), wholePart(kValue)];
  if (!(n >= 0) || !(k >= 0)) return NUM_ERROR;
  if (k > n) return 0;
  if (k === n || k === 1) return 1;
  if (k === 0) return 0;
  return Number.isSafeInteger(n) ? largeStirling(n, k) : NUM_ERROR;
}

/** The Bell triangle's next row: it starts with the last of `row`, each next the one before plus the one above. */
const nextBellRow = (row: readonly bigint[]): bigint[] =>
  row.reduce<bigint[]>(
    (next, above) => {
      next.push((next.at(-1) ?? 0n) + above);
      return next;
    },
    [row.at(-1) ?? 1n],
  );

/** B(n), the first of the triangle's row n, or null once a row's first passes 2^53. */
function bellNumber(n: number, row: readonly bigint[] = [1n], at = 0): bigint | null {
  const first = row[0] ?? 1n;
  if (first > LARGEST_EXACT) return null;
  return at === n ? first : bellNumber(n, nextBellRow(row), at + 1);
}

/** BELL: the ways to split n things into non-empty groups. */
export function bell(value: number): number | SpreadsheetError {
  const n = wholePart(value);
  if (!(n >= 0)) return NUM_ERROR;
  const count = bellNumber(n);
  return count === null ? NUM_ERROR : Number(count);
}

/** C(n) by C(m+1) = C(m)·2(2m+1)/(m+2), or null once one passes 2^53. */
function catalanNumber(n: number, at = 0, count = 1n): bigint | null {
  if (count > LARGEST_EXACT) return null;
  if (at === n) return count;
  const m = BigInt(at);
  return catalanNumber(n, at + 1, (count * 2n * (2n * m + 1n)) / (m + 2n));
}

/** CATALAN: C(2n, n)/(n + 1), the ways to bracket n + 1 factors among others. */
export function catalan(value: number): number | SpreadsheetError {
  const n = wholePart(value);
  if (!(n >= 0)) return NUM_ERROR;
  const count = catalanNumber(n);
  return count === null ? NUM_ERROR : Number(count);
}
