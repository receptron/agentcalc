/**
 * Upper bounds on the studentized range's tail, in logs, to tell a tail that rounds to 0 from one worth integrating
 * again below the smallest normal double. The range of k normals passes w only if one of the k(k − 1)/2 pairs
 * differs by more than w, and P(|Z_i − Z_j| > w) = erfc(w/2) ≤ exp(−w²/4). With ν degrees of freedom the range is
 * read at w = q·s for s² = χ²_ν/ν, and E[exp(−q²s²/4)] = (1 + t²/ν)^(−ν/2) for t = q/√2.
 */

// ln of half the smallest subnormal: a tail below it rounds to 0.
const LOG_HALF_SMALLEST_SUBNORMAL = -1075 * Math.LN2;
// A nat of room for the rounding in the bounds' own logarithms.
const ROOM = 1;

const logPairs = (k: number): number => Math.log((k * (k - 1)) / 2);

/** ln of an upper bound on P(range of k standard normals > w), for w ≥ 0 (a negative w would square to a false bound); −∞ where w² passes the largest number. */
export const logRangeTailBound = (w: number, k: number): number => logPairs(k) - (w * w) / 4;

/** ln(1 + u²), finite for every finite u: past 1 it is 2 ln|u| + ln(1 + 1/u²), whose last term is 0 where u² overflows. */
export function log1pSquare(u: number): number {
  const size = Math.abs(u);
  return size <= 1 ? Math.log1p(size * size) : 2 * Math.log(size) + Math.log1p(1 / (size * size));
}

/** ln of an upper bound on P(Q > √2·t) for k groups and ν = df degrees of freedom, for t ≥ 0 (a negative t would square to a false bound). */
export const logStudentizedTailBound = (t: number, k: number, df: number): number => logPairs(k) - (df / 2) * log1pSquare(t / Math.sqrt(df));

/** Whether a tail with this log bound is certain to round to 0. */
export const roundsToZero = (logBound: number): boolean => logBound < LOG_HALF_SMALLEST_SUBNORMAL - ROOM;
