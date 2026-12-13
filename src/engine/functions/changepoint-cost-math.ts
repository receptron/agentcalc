/**
 * The L2 cost of a segment of a series, as ruptures' CostL2: the sum of squared deviations from the
 * segment's mean, `x[start:end].var() · (end − start)`, which numpy computes in two passes. Running totals
 * of the points and their squares make each segment O(1), but subtracting them loses digits when a
 * segment's level is far from its spread; so the totals are kept as exact pairs of doubles (double-double),
 * and the cost is formed from them as Σx² − 2c·Σx + m·c² at the segment's mean c. The pairs live in
 * two-slot arrays updated in place, because the searches weigh tens of millions of segments.
 */

/** The cost of points start … end − 1 (counted from 0). */
export type SegmentCost = (start: number, end: number) => number;

// Veltkamp's splitter for doubles: 2^27 + 1.
const SPLITTER = 134217729;

/** The part of p below its high half, so that the halves' products are exact (Veltkamp). */
function lowHalf(p: number): number {
  const scaled = SPLITTER * p;
  return p - (scaled - (scaled - p));
}

/** What rounding took from a·b when it became `product` (Dekker's TwoProduct). */
function productError(a: number, b: number, product: number): number {
  const aLow = lowHalf(a);
  const bLow = lowHalf(b);
  const aHigh = a - aLow;
  const bHigh = b - bLow;
  return aHigh * bHigh - product + aHigh * bLow + aLow * bHigh + aLow * bLow;
}

/** pair += high + low, in place. */
function addTo(pair: Float64Array, high: number, low: number): void {
  const current = pair[0] ?? 0;
  const sum = current + high;
  const back = sum - current;
  const rest = current - (sum - back) + (high - back) + (pair[1] ?? 0) + low;
  pair[0] = sum + rest;
  pair[1] = rest - ((pair[0] ?? 0) - sum);
}

/** pair += a·b, exactly as far as a pair holds it. */
function addProductTo(pair: Float64Array, a: number, b: number): void {
  const product = a * b;
  addTo(pair, product, productError(a, b, product));
}

/** Running totals of the points and of their squares as pairs: [high, low] at 2i and 2i + 1. */
function runningTotals(values: readonly number[]): { sums: Float64Array; squares: Float64Array } {
  const sums = new Float64Array(2 * values.length + 2);
  const squares = new Float64Array(2 * values.length + 2);
  const [sum, square] = [new Float64Array(2), new Float64Array(2)];
  values.forEach((value, i) => {
    addTo(sum, value, 0);
    addProductTo(square, value, value);
    sums.set(sum, 2 * i + 2);
    squares.set(square, 2 * i + 2);
  });
  return { sums, squares };
}

/** pair = totals at end − totals at start. */
function difference(pair: Float64Array, totals: Float64Array, start: number, end: number): void {
  pair[0] = totals[2 * end] ?? 0;
  pair[1] = totals[2 * end + 1] ?? 0;
  addTo(pair, -(totals[2 * start] ?? 0), -(totals[2 * start + 1] ?? 0));
}

/** The L2 cost of any segment of values. */
export function l2Cost(values: readonly number[]): SegmentCost {
  const { sums, squares } = runningTotals(values);
  const total = new Float64Array(2);
  const spread = new Float64Array(2);
  return (start, end) => {
    const points = end - start;
    difference(total, sums, start, end);
    difference(spread, squares, start, end);
    const mean = ((total[0] ?? 0) + (total[1] ?? 0)) / points;
    addProductTo(spread, -2 * mean, total[0] ?? 0);
    addTo(spread, -2 * mean * (total[1] ?? 0), 0);
    const meanSquare = mean * mean;
    addProductTo(spread, points, meanSquare);
    addTo(spread, points * productError(mean, mean, meanSquare), 0);
    return Math.max(0, (spread[0] ?? 0) + (spread[1] ?? 0));
  };
}
