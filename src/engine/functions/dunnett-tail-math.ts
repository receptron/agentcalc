/**
 * The tail of Dunnett's multivariate t: P(some Tⱼ passes the bound), the Tⱼ correlated λⱼλₗ as
 * comparisons against one control are (λⱼ = √(nⱼ/(nⱼ + n₀))) and sharing ν degrees of freedom. The
 * product correlation makes Tⱼ = (λⱼW + √(1 − λⱼ²)Eⱼ)/S, W and the Eⱼ independent standard normals and
 * S = √(χ²_ν/ν), so the tail is a double integral over S and W, worked out by adaptive Gauss-Kronrod
 * where scipy uses randomised quasi-Monte Carlo. Pure.
 */

import { doubledStudentTail, normalDensity, normalUpperTail, studentTwoTailQuantile, studentUpperQuantile, studentUpperTail } from "./distribution-math";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { brentRoot } from "./brent-math";
import { integrate } from "./quadrature";
import { scaleBreaks, scaleDensity, sortedBreaks } from "./studentized-range-math";

/** "two-sided" bounds |Tⱼ|; "greater" bounds Tⱼ from above ("less" is "greater" mirrored). */
export type DunnettSide = "two-sided" | "greater";

// The inner integral is asked for more digits than the outer, as the studentized range's is.
const INNER_RELATIVE_ERROR = 1e-11;
const OUTER_RELATIVE_ERROR = 1e-10;
// Past these many standard deviations from 0, or from where a comparison's tail peaks, W's density
// holds nothing a p value can show.
const NORMAL_REACH = 10;
const NORMAL_STEPS = [-NORMAL_REACH / 2, 0, NORMAL_REACH / 2];
// W's bulk keeps its own breaks out to NORMAL_REACH, whatever range the peaks stretch W's to.
const BULK_BREAKS = [-NORMAL_REACH, ...NORMAL_STEPS, NORMAL_REACH];
/** Multiples of a comparison's step width, √(1 − λ²)/λ, around where its bound meets W, where that width is
 *  below NARROW_STEP: for λ near 1 the step is far narrower than a piece of W's bulk, and quadrature nodes
 *  would step over it. A wider step is smooth on the bulk's pieces and needs only the turn itself. */
const TURN_WIDTHS = [-8, -4, -1, 0, 1, 4, 8];
const NARROW_STEP = 1;
// Breaks closer than this share of the narrowest step width are one: comparisons of nearly equal size
// put their turns together, and a piece per pair of them would multiply the work for nothing.
const MERGE_SHARE = 0.5;
// Where Šidák's bracket fails to change sign, the search falls back to one from CRITICAL_LOW, doubled up.
const CRITICAL_LOW = 1e-3;
const MAX_DOUBLINGS = 60;
const CRITICAL_XTOL = 1e-14;

/** One comparison's weight on W, λ, and its own spread, √(1 − λ²). */
interface Loading {
  shared: number;
  own: number;
}

export const loadingsOf = (control: number, sizes: readonly number[]): Loading[] =>
  sizes.map((size) => {
    const share = size / (size + control);
    return { shared: Math.sqrt(share), own: Math.sqrt(control / (size + control)) };
  });

/** P(Eⱼ falls past the bound) given W = w and the bound b = c·S. */
function outside(bound: number, w: number, { shared, own }: Loading, side: DunnettSide): number {
  const above = normalUpperTail((bound - shared * w) / own);
  return side === "greater" ? above : Math.min(1, above + normalUpperTail((bound + shared * w) / own));
}

/** 1 − Πⱼ(1 − qⱼ), as −expm1(Σ log1p(−qⱼ)) so that a small tail keeps its digits. */
const anyOutside = (bound: number, w: number, loadings: readonly Loading[], side: DunnettSide): number =>
  -Math.expm1(loadings.reduce((sum, loading) => sum + Math.log1p(-outside(bound, w, loading, side)), 0));

/** `breaks` (sorted) with each one closer than `gap` to the last kept dropped; both ends are kept. */
function thinned(breaks: readonly number[], gap: number): number[] {
  const kept = breaks.reduce<number[]>((list, point) => (list.length === 0 || point - (list.at(-1) ?? point) >= gap ? [...list, point] : list), []);
  const [last, high] = [kept.at(-1), breaks.at(-1)];
  return last === high || high === undefined ? kept : [...kept.slice(0, kept.length > 1 ? -1 : kept.length), high];
}

/** The breaks over W for bound b. Given λW + √(1 − λ²)E past b, W sits near λb, which for λ near 1 and a
 *  large b is far past W's bulk; the range reaches past every such peak, with breaks around each and
 *  around where each comparison's bound meets W, at multiples of its step width. */
function breaksOver(bound: number, loadings: readonly Loading[]): number[] {
  const peaks = loadings.flatMap(({ shared }) => [shared * bound, -shared * bound]);
  const reach = NORMAL_REACH + Math.max(...peaks.map(Math.abs));
  const narrowest = Math.min(NARROW_STEP, ...loadings.map(({ shared, own }) => own / shared));
  const turns = loadings.flatMap(({ shared, own }) => {
    const width = own / shared;
    return [bound / shared, -bound / shared].flatMap((turn) => (width < NARROW_STEP ? TURN_WIDTHS.map((multiple) => turn + multiple * width) : [turn]));
  });
  const aroundPeaks = peaks.flatMap((peak) => NORMAL_STEPS.map((step) => peak + step));
  return thinned(sortedBreaks([...BULK_BREAKS, ...aroundPeaks, ...turns], -reach, reach), MERGE_SHARE * narrowest);
}

/** The tail given S, over W. A bound past the largest number (c·S overflowing) is passed by no comparison,
 *  and one below the most negative by every one. */
function tailGiven(bound: number, loadings: readonly Loading[], side: DunnettSide): number {
  if (!Number.isFinite(bound)) return bound > 0 ? 0 : 1;
  return integrate((w) => normalDensity(w) * anyOutside(bound, w, loadings, side), breaksOver(bound, loadings), INNER_RELATIVE_ERROR);
}

/** One comparison's tail at c: each Tⱼ alone is Student's t on df degrees of freedom. */
const singleTail = (c: number, df: number, side: DunnettSide): number =>
  side === "two-sided" ? Math.min(1, doubledStudentTail(Math.abs(c), df)) : studentUpperTail(c, df);

/** P(some Tⱼ passes c): max |Tⱼ| > c two-sided, max Tⱼ > c greater. It is held between one comparison's
 *  tail and the sum of all of theirs (Bonferroni), bounds that hold whatever the integral's error; where
 *  they meet (one comparison, or a tail of 0 or 1) it is that, without the integral. */
export function dunnettTail(c: number, loadings: readonly Loading[], df: number, side: DunnettSide): number {
  if (side === "two-sided" && c <= 0) return 1;
  if (!Number.isFinite(c)) return c > 0 ? 0 : 1;
  const single = singleTail(c, df, side);
  const bonferroni = Math.min(1, loadings.length * single);
  if (bonferroni === single) return single;
  const breaks = scaleBreaks(Math.abs(c), df);
  const tail = integrate((s) => scaleDensity(s, df) * tailGiven(c * s, loadings, side), breaks, OUTER_RELATIVE_ERROR);
  return Math.min(bonferroni, Math.max(single, tail));
}

/** [one comparison's critical value, Šidák's]: the multivariate t's lies between, its comparisons
 *  being positively dependent. */
function sidakBracket(alpha: number, count: number, df: number, side: DunnettSide): [number, number] {
  const each = -Math.expm1(Math.log1p(-alpha) / count);
  const quantile = (level: number): number => (side === "two-sided" ? studentTwoTailQuantile(level, df) : studentUpperQuantile(level, df));
  return [quantile(alpha), quantile(each)];
}

/** The c whose tail is alpha, by Brent's method in Šidák's bracket (or, should that not change sign, one
 *  grown from CRITICAL_LOW); one comparison's is Student's quantile itself. NaN when none is found. */
export function dunnettCritical(alpha: number, loadings: readonly Loading[], df: number, side: DunnettSide): number {
  const [low, high] = sidakBracket(alpha, loadings.length, df, side);
  if (loadings.length === 1) return low;
  // Brent's method evaluates the bracket's ends again, which the sign check has just done.
  const gaps = new Map<number, number>();
  const gap = (c: number): number => gaps.get(c) ?? gaps.set(c, Math.log(dunnettTail(c, loadings, df, side)) - Math.log(alpha)).get(c) ?? Number.NaN;
  const brackets = gap(low) >= 0 && gap(high) <= 0;
  const upperFrom = (c: number, steps: number): number => (gap(c) > 0 && steps < MAX_DOUBLINGS ? upperFrom(2 * c, steps + 1) : c);
  const root = brackets ? brentRoot(gap, low, high, CRITICAL_XTOL) : brentRoot(gap, CRITICAL_LOW, upperFrom(high, 0), CRITICAL_XTOL);
  return isSpreadsheetErrorValue(root) ? Number.NaN : root;
}
