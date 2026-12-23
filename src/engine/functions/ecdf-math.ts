/**
 * ECDF: the empirical distribution function of a sample, as scipy.stats.ecdf answers it for uncensored data, with
 * the Dvoretzky-Kiefer-Wolfowitz confidence band statsmodels draws around it (F ± √(ln(2/α) / 2n), kept in
 * [0, 1]). Pure.
 */

export interface EcdfPoint {
  x: number;
  cdf: number;
  lower: number;
  upper: number;
}

/** The count of sorted values at or below x, by bisection. */
function countAtOrBelow(sorted: readonly number[], x: number): number {
  const range = { low: 0, high: sorted.length };
  while (range.low < range.high) {
    const middle = Math.floor((range.low + range.high) / 2);
    if ((sorted[middle] ?? 0) <= x) range.low = middle + 1;
    else range.high = middle;
  }
  return range.low;
}

const shareAtOrBelow = (sorted: readonly number[], x: number): number => countAtOrBelow(sorted, x) / sorted.length;

/** The DKW band's half-width at confidence 1 − α. */
const halfWidth = (count: number, confidence: number): number => Math.sqrt(Math.log(2 / (1 - confidence)) / (2 * count));

const clamped = (value: number): number => Math.min(1, Math.max(0, value));

/** F, with its band, at each of `at` (each distinct value, in order, when left out). */
export function ecdf(values: readonly number[], at: readonly number[] | undefined, confidence: number): EcdfPoint[] {
  const sorted = values.toSorted((a, b) => a - b);
  const points = at ?? sorted.filter((value, index) => value !== sorted[index + 1]);
  const width = halfWidth(sorted.length, confidence);
  return points.map((x) => {
    const cdf = shareAtOrBelow(sorted, x);
    return { x, cdf, lower: clamped(cdf - width), upper: clamped(cdf + width) };
  });
}
