/**
 * The exact rank of a sandwich's score rows, which decides whether a robust Wald test's block is singular (#525). A
 * Gram matrix of exact rows with positive weights is singular from coefficient `first` on exactly when those rows, read
 * from that column, have rank below their width; the rounded Gram matrix cannot say so, since rounding can leave a
 * singular one full rank and a full-rank one near singular. Pure.
 */

/** A covariance and, where its scores were exact, whether its block from each first coefficient on is singular. */
export type RankedCovariance = number[][] & { readonly exactlySingularFrom?: readonly boolean[] };

// The first coefficients a Wald block can start from: every coefficient, or every one but the constant.
const WALD_FIRSTS = [0, 1];

interface EchelonRow {
  pivot: number;
  entries: bigint[];
}

const absolute = (value: bigint): bigint => (value < 0n ? -value : value);
const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? absolute(a) : gcd(b, a % b));

/** The row over the gcd of its entries, so the elimination's numbers stay as short as the row allows. */
function primitive(entries: bigint[]): bigint[] {
  const divisor = entries.reduce(gcd, 0n);
  return divisor > 1n ? entries.map((value) => value / divisor) : entries;
}

/** `entries` with each echelon row's pivot eliminated in turn; each later row is 0 at every earlier pivot. */
const reduced = (entries: bigint[], echelon: readonly EchelonRow[]): bigint[] =>
  echelon.reduce((row, { pivot, entries: basis }) => {
    const [own, theirs] = [row[pivot] ?? 0n, basis[pivot] ?? 1n];
    return own === 0n ? row : primitive(row.map((value, at) => theirs * value - own * (basis[at] ?? 0n)));
  }, entries);

/** Whether the rows, read from column `first` to `width`, have rank below `width − first`. */
export function isRankDeficientFrom(rows: readonly (readonly bigint[])[], first: number, width: number): boolean {
  const echelon: EchelonRow[] = [];
  const size = width - first;
  rows.some((row) => {
    const entries = reduced(row.slice(first, width), echelon);
    const pivot = entries.findIndex((value) => value !== 0n);
    if (pivot >= 0) echelon.push({ pivot, entries });
    return echelon.length >= size;
  });
  return echelon.length < size;
}

/** The covariance with, for each Wald block's first coefficient, whether the exact rows make that block singular. */
export const rankedCovariance = (matrix: number[][], rows: readonly (readonly bigint[])[], width: number): RankedCovariance =>
  Object.assign(matrix, { exactlySingularFrom: WALD_FIRSTS.map((first) => isRankDeficientFrom(rows, first, width)) });

/** A covariance scaled entry by entry keeps its exact verdicts: a positive factor changes no block's rank. */
export const withRanks = (scaled: number[][], { exactlySingularFrom }: RankedCovariance): RankedCovariance =>
  exactlySingularFrom === undefined ? scaled : Object.assign(scaled, { exactlySingularFrom });
