/**
 * The standard normal cut to [a, b] without a difference of Φs or of large logs, for truncnorm. For 0 ≤ x ≤ y the
 * upper tail's ratio Q(y)/Q(x) is e^(−(y² − x²)/2)·R(y)/R(x), R = Q/φ the Mills ratio and the squares' gap carried as
 * a pair, so it keeps its digits whatever the size of ln Q(x). Where that ratio is above ½, 1 − Q(y)/Q(x) would cancel,
 * and is −expm1(−H) instead, H = ∫ λ over [x, y] for the hazard λ = 1/R, a sum of positive terms. On an interval past
 * 0 the CDF and SF are such shares of Q(lo); one across 0 sums its two halves from 0; one below 0 is a mirror. Pure.
 */

import { ddAdd, twoProduct, type DoubleDouble } from "./double-double-math";
import { normalCdf } from "./distribution-math";
import { gaussRule, type GaussRule } from "./gauss-nodes-math";

const HALF = 0.5;
const LOG_SQRT_2PI = HALF * Math.log(2 * Math.PI);
const INV_SQRT_2PI = 1 / Math.sqrt(2 * Math.PI);
// From here up the Mills ratio's continued fraction settles in a few dozen terms; below it φ/Q has no cancellation.
const FRACTION_FROM = 3;
// The continued fraction settles to a unit in about 600/x² terms, measured against mpmath from x = 3 up; this is
// near twice that.
const FRACTION_TERMS_SCALE = 1024;
const MIN_FRACTION_TERMS = 8;
// λ's nearest complex singularity (a zero of erfc) is a few units from any piece, so this rule is exact to rounding.
const NODES = 8;

/** The n-point Gauss–Legendre rule on [−1, 1]. */
function legendreRule(): GaussRule {
  const rule = gaussRule("legendre", NODES, 0);
  if (rule === null) throw new Error(`no ${NODES}-point Gauss–Legendre rule`);
  return rule;
}
const RULE = legendreRule();

/** φ(x), x² carried exactly and the constant outside the exponential, whose argument is then exact. */
function normalDensityExact(x: number): number {
  const [square, squareError] = twoProduct(x, x);
  return Math.exp(-HALF * square) * (1 - HALF * squareError) * INV_SQRT_2PI;
}

/** Q(x)/φ(x) = 1/(x + 1/(x + 2/(x + 3/(x + …)))) for x ≥ FRACTION_FROM, summed from its deepest term. */
function millsRatio(x: number): number {
  const terms = Math.max(MIN_FRACTION_TERMS, Math.ceil(FRACTION_TERMS_SCALE / (x * x)));
  const depths = Array.from({ length: terms }, (_, index) => terms - index);
  return 1 / (x + depths.reduce((inner, depth) => depth / (x + inner), 0));
}

/** R(x) = Q(x)/φ(x) for x ≥ 0. */
const millsAt = (x: number): number => (x < FRACTION_FROM ? normalCdf(-x) / normalDensityExact(x) : millsRatio(x));

/** λ(x) = φ(x)/Q(x), the normal's hazard, for x ≥ 0. */
export const normalHazard = (x: number): number => 1 / millsAt(x);

/** ∫ λ over [from, to] by the rule. */
function pieceIntegral(from: number, to: number): number {
  const half = (to - from) / 2;
  const middle = from + half;
  return half * RULE.nodes.reduce((sum, node, index) => sum + (RULE.weights[index] ?? 0) * normalHazard(middle + half * node), 0);
}

/** The pieces' ends from x to y, each piece as wide as its start is far from 0 and at least 1, so that λ varies by a
 *  bounded share on it; the ends do not depend on y, so H grows with y. */
function pieceEnds(x: number, y: number): number[] {
  const ends = [x];
  for (let end = x; end < y; ends.push(end)) end = Math.min(y, end + Math.max(1, end));
  return ends;
}

/** H(x, y) = ln(Q(x)/Q(y)) = ∫ λ over [x, y] for 0 ≤ x ≤ y, finite. */
export function cumulativeHazard(x: number, y: number): number {
  const ends = pieceEnds(x, y);
  return ends.slice(1).reduce((sum, end, index) => sum + pieceIntegral(ends[index] ?? x, end), 0);
}

/** (y² − x²)/2 as a pair, from the squares' exact pairs; past their range from (y − x)(y + x). */
function halfSquareGap(x: number, y: number): DoubleDouble {
  if (!Number.isFinite(y * y)) return { hi: HALF * (y - x) * (y + x), lo: 0 };
  const [ySquare, yError] = twoProduct(y, y);
  const [xSquare, xError] = twoProduct(x, x);
  const gap = ddAdd({ hi: ySquare, lo: yError }, { hi: -xSquare, lo: -xError });
  return { hi: HALF * gap.hi, lo: HALF * gap.lo };
}

/** e^(−e) for a pair e: the low part moves the exponential by a factor 1 − lo. */
const negativeExp = (exponent: DoubleDouble): number => Math.exp(-exponent.hi) * (1 - exponent.lo);

/** Q(y)/Q(x) for 0 ≤ x ≤ y. */
export const tailRatio = (x: number, y: number): number => (y === Number.POSITIVE_INFINITY ? 0 : (negativeExp(halfSquareGap(x, y)) * millsAt(y)) / millsAt(x));

/** 1 − Q(y)/Q(x) = (Q(x) − Q(y))/Q(x) for 0 ≤ x ≤ y: from H where the ratio is above ½ and the difference would cancel. */
function shareBetween(x: number, y: number): number {
  const ratio = tailRatio(x, y);
  return ratio > HALF ? -Math.expm1(-cumulativeHazard(x, y)) : 1 - ratio;
}

export interface Tails {
  cdf: number;
  sf: number;
}

/** CDF and SF at lo ≤ y ≤ hi on an interval past 0, each a ratio to Q(lo). */
function upperTails(y: number, lo: number, hi: number): Tails {
  const total = shareBetween(lo, hi);
  return { cdf: shareBetween(lo, y) / total, sf: (tailRatio(lo, y) * shareBetween(y, hi)) / total };
}

/** Φ(c) − ½ for c ≥ 0. */
export const halfNormalMass = (c: number): number => HALF * shareBetween(0, c);
/** Q(x) − Q(y) for 0 ≤ x ≤ y. */
const tailMass = (x: number, y: number): number => (x === 0 ? HALF : normalDensityExact(x) * millsAt(x)) * shareBetween(x, y);

/** CDF and SF at a ≤ y ≤ b on an interval across 0, its masses summed from 0. */
function acrossZeroTails(y: number, a: number, b: number): Tails {
  const total = halfNormalMass(-a) + halfNormalMass(b);
  const below = y <= 0 ? tailMass(-y, -a) : halfNormalMass(-a) + halfNormalMass(y);
  const above = y >= 0 ? tailMass(y, b) : halfNormalMass(-y) + halfNormalMass(b);
  return { cdf: below / total, sf: above / total };
}

/** The CDF and SF at y of the standard normal cut to [a, b], a < b; 0 and 1 outside it. */
export function truncatedNormalTails(y: number, a: number, b: number): Tails {
  const at = Math.min(Math.max(y, a), b);
  if (a >= 0) return upperTails(at, a, b);
  if (b > 0) return acrossZeroTails(at, a, b);
  const mirror = upperTails(-at, -b, -a);
  return { cdf: mirror.sf, sf: mirror.cdf };
}

/** ln of its density at y: on a half-line ln φ(y) − ln Q(lo) is −(y² − lo²)/2 + ln λ(lo), no large log formed. */
export function truncatedNormalLogDensity(y: number, a: number, b: number): number {
  if (a < 0 && b > 0) return -HALF * y * y - LOG_SQRT_2PI - Math.log(halfNormalMass(-a) + halfNormalMass(b));
  const [lo, hi, at] = a >= 0 ? [a, b, y] : [-b, -a, -y];
  const gap = halfSquareGap(lo, at);
  return -gap.hi - gap.lo + Math.log(normalHazard(lo)) - Math.log(shareBetween(lo, hi));
}
