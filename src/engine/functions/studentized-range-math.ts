/**
 * The studentized range distribution, the range of k standard normal values divided by an
 * independent √(χ²_ν / ν): its upper tail as a double integral (adaptive Gauss-Kronrod over both),
 * and the quantile of that tail. Tukey's HSD takes its p values and its interval from them.
 */

import { SMALLEST_NORMAL } from "../decimalText";
import { normalDensity, normalUpperTail } from "./distribution-math";
import { logRangeTailBound, logStudentizedTailBound, roundsToZero } from "./studentized-range-bounds";
import { log1pmx } from "./log1pmx";
import { integrate } from "./quadrature";
import { logGamma, stirlingCorrection } from "./special-functions";

// The inner integral is asked for more digits than the outer, so its rounding does not read to the
// outer one as an error that halving cannot remove.
const INNER_RELATIVE_ERROR = 1e-13;
const OUTER_RELATIVE_ERROR = 1e-10;
const MAX_QUANTILE_STEPS = 100;
const QUANTILE_WIDTH = 1e-13;
// Past these many standard deviations the normal density holds nothing a p value can show.
const NORMAL_REACH = 10;
const PEAK_REACH = 12;
const STIRLING_FROM = 10;
const LN_SQRT_2PI = 0.5 * Math.log(2 * Math.PI);
const SCALE_SPREADS = [-8, -4, -2, 0, 2, 4, 8, 16, 40];
const SMALL_SCALE_SHARES = [0.125, 0.25, 0.5, 0.75];
/** Multiples of the point where s's density meets the range's tail: for a large q and few degrees of
 *  freedom the mass spreads over several of them, which one wide interval's nodes would step over. */
const PRODUCT_MULTIPLES = [0.5, 1, 2, 4, 8, 16, 32];
const SMALL_SQUARE = 0.5;
// A tail below the smallest normal double is integrated again with its integrand times 2^LIFT_BITS and scaled back
// once, so it rounds once where its pieces underflowed. The quadrature's rules are relative, so they decide alike on
// an integrand whose values stay normal; the second pass is a new integration because underflow changed the first. Enough to keep every piece that
// matters normal, small enough that k times the largest density stays far from overflow.
const LIFT_BITS = 256;
const LIFT = 2 ** LIFT_BITS;
const UNLIFT = 2 ** -LIFT_BITS;

/** Σ_{j<m} a^j c^(m−1−j) with a = b + c, so that a^m − c^m = b times it, without the cancellation
 *  of forming a^m − c^m when b is small beside a. */
function powerDifferenceRatio(a: number, b: number, c: number, m: number): number {
  if (c === 0) return a ** (m - 1);
  const t = b / c;
  if (t === 0) return m * c ** (m - 1);
  return t <= 1 ? (c ** (m - 1) * Math.expm1(m * Math.log1p(t))) / t : (a ** m - c ** m) / b;
}

interface Tails {
  lower: number;
  upper: number;
}

/** P(Z ≤ z) and P(Z > z) from one evaluation, the smaller computed directly. */
function tailsAt(z: number): Tails {
  const small = normalUpperTail(Math.abs(z));
  return z >= 0 ? { lower: 1 - small, upper: small } : { lower: small, upper: 1 - small };
}

/** The density in z of "the largest of k normals is z and the range is above w", times `lift`. P(z − w < Z < z)
 *  is taken from the upper tails above 0, where the lower ones are both near 1. */
function rangeTailDensity(z: number, w: number, k: number, lift: number): number {
  const [top, bottom] = [tailsAt(z), tailsAt(z - w)];
  const inside = z - w > 0 ? bottom.upper - top.upper : top.lower - bottom.lower;
  return k * normalDensity(z) * lift * bottom.lower * powerDifferenceRatio(top.lower, bottom.lower, Math.max(0, inside), k - 1);
}

export const sortedBreaks = (points: number[], low: number, high: number): number[] =>
  [...new Set([low, ...points.filter((point) => point > low && point < high), high])].toSorted((left, right) => left - right);

/** P(range of k standard normals > w). */
export function rangeUpperTail(w: number, k: number): number {
  const plain = liftedRangeTail(w, k, 1);
  if (plain >= SMALLEST_NORMAL) return plain;
  return roundsToZero(logRangeTailBound(w, k)) ? 0 : liftedRangeTail(w, k, LIFT) * UNLIFT;
}

/** P(range of k standard normals > w) times `lift`, its integrand lifted so no piece of a tiny tail underflows. */
function liftedRangeTail(w: number, k: number, lift: number): number {
  if (w <= 0) return lift;
  // A range past the largest number is never exceeded; integrating out to it would give NaN.
  if (w === Number.POSITIVE_INFINITY) return 0;
  const peak = w / 2;
  const breaks = sortedBreaks(
    [-NORMAL_REACH / 2, 0, NORMAL_REACH / 2, peak - NORMAL_REACH / 2, peak, peak + NORMAL_REACH / 2],
    -NORMAL_REACH,
    Math.max(NORMAL_REACH, peak + PEAK_REACH),
  );
  return Math.min(
    lift,
    integrate((z) => rangeTailDensity(z, w, k, lift), breaks, INNER_RELATIVE_ERROR),
  );
}

/** h ln h − h − ln Γ(h), through Stirling's series once h is large enough to cancel. */
const stirlingRest = (h: number): number => (h >= STIRLING_FROM ? 0.5 * Math.log(h) - LN_SQRT_2PI - stirlingCorrection(h) : h * Math.log(h) - h - logGamma(h));

/** ln s² − (s² − 1): through log1pmx near s = 1, where the two cancel; below, ln s² taken directly,
 *  since s² − 1 formed in a double has lost the digits of a small s². */
const logShape = (s: number): number => (s * s < SMALL_SQUARE ? 2 * Math.log(s) - (s * s - 1) : log1pmx((s - 1) * (s + 1)));

/** The density of s = √(χ²_ν / ν), as ln 2 + (h ln h − h − ln Γ(h)) + h·(ln s² − (s² − 1)) − ln s with h = ν/2. */
export function scaleDensity(s: number, df: number): number {
  if (s <= 0) return 0;
  const h = df / 2;
  return Math.exp(Math.LN2 + stirlingRest(h) + h * logShape(s) - Math.log(s));
}

/** Where s's density and the range's tail at q·s meet, given q/√2: around s's mode, and toward 0 for a large q. */
export function scaleBreaks(halfRange: number, df: number): number[] {
  const mode = Math.sqrt(Math.max(0, df - 1) / df);
  const spread = 1 / Math.sqrt(2 * df);
  const product = Math.sqrt(Math.max(0.5, df - 1)) / Math.hypot(Math.sqrt(df), halfRange);
  const points = [
    ...SCALE_SPREADS.map((count) => mode + count * spread),
    ...SMALL_SCALE_SHARES.map((share) => share * mode),
    ...PRODUCT_MULTIPLES.map((multiple) => multiple * product),
  ];
  return sortedBreaks(points, 0, mode + (SCALE_SPREADS.at(-1) ?? 0) * spread);
}

/** ∫ s's density × the range's tail at rangeAt(s), over the breaks for q/√2 = halfRange. */
function tailOver(rangeAt: (s: number) => number, halfRange: number, k: number, df: number): number {
  const plain = liftedTailOver(rangeAt, halfRange, k, df, 1);
  if (plain >= SMALLEST_NORMAL) return plain;
  return roundsToZero(logStudentizedTailBound(halfRange, k, df)) ? 0 : liftedTailOver(rangeAt, halfRange, k, df, LIFT) * UNLIFT;
}

/** `tailOver` times `lift`, the inner tail lifted by it, so neither integral's pieces underflow. */
function liftedTailOver(rangeAt: (s: number) => number, halfRange: number, k: number, df: number, lift: number): number {
  const inner = (s: number): number => liftedRangeTail(rangeAt(s), k, lift);
  const tail = integrate((s) => scaleDensity(s, df) * inner(s), scaleBreaks(halfRange, df), OUTER_RELATIVE_ERROR);
  return Math.min(lift, Math.max(0, tail));
}

/** P(Q > q) for the studentized range of k groups with ν degrees of freedom. */
export function studentizedRangeUpper(q: number, k: number, df: number): number {
  if (q <= 0) return 1;
  return tailOver((s) => q * s, q / Math.SQRT2, k, df);
}

/** P(Q > √2·t), never forming √2·t, which passes the largest number for a t that does not. */
export function studentizedRangeUpperAtRootTwo(t: number, k: number, df: number): number {
  if (t <= 0) return 1;
  return tailOver((s) => Math.SQRT2 * (t * s), t, k, df);
}

interface Point {
  q: number;
  gap: number;
}

/** ln P(Q > q) − ln alpha, which falls as q grows and is nearly straight in q. */
const logGap = (q: number, alpha: number, k: number, df: number): Point => ({ q, gap: Math.log(studentizedRangeUpper(q, k, df)) - Math.log(alpha) });

/** A bracket [low, high] whose gaps differ in sign, doubling high from k. */
function quantileBracket(alpha: number, k: number, df: number): { low: Point; high: Point } {
  const high = { point: logGap(k, alpha, k, df) };
  while (high.point.gap > 0 && high.point.q < Number.MAX_VALUE / 2) high.point = logGap(2 * high.point.q, alpha, k, df);
  return { low: { q: 0, gap: -Math.log(alpha) }, high: high.point };
}

interface Search {
  low: Point;
  high: Point;
  /** The end kept by the step before, -1 low and 1 high, 0 at the start. */
  kept: number;
  q: number;
}

/** One Illinois step: the secant point of the bracket replaces the end on its side; an end kept twice
 *  running has its gap halved, so it cannot stall the search. Answers whether q moved by more than
 *  QUANTILE_WIDTH of itself. */
function illinoisStep(search: Search, alpha: number, k: number, df: number): boolean {
  const { low, high } = search;
  const q = (low.q * high.gap - high.q * low.gap) / (high.gap - low.gap);
  const moved = !(Math.abs(q - search.q) <= QUANTILE_WIDTH * q);
  const next = logGap(q, alpha, k, df);
  const keeps = next.gap > 0 ? 1 : -1;
  if (keeps === 1) search.low = next;
  else search.high = next;
  if (keeps === search.kept && keeps === 1) search.high = { q: high.q, gap: high.gap / 2 };
  if (keeps === search.kept && keeps === -1) search.low = { q: low.q, gap: low.gap / 2 };
  [search.kept, search.q] = [keeps, q];
  return moved && next.gap !== 0;
}

/** The q with P(Q > q) = alpha, 0 < alpha < 1, by the Illinois variant of regula falsi on the log
 *  tail, which needs a handful of evaluations of the double integral. */
export function studentizedRangeUpperQuantile(alpha: number, k: number, df: number): number {
  const search: Search = { ...quantileBracket(alpha, k, df), kept: 0, q: Number.NaN };
  for (let step = 0; step < MAX_QUANTILE_STEPS && illinoisStep(search, alpha, k, df); step += 1);
  return search.q;
}
