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
// Past this, e^(−x²/2) is below the smallest double, and x² would overflow the split twoProduct makes.
const DENSITY_REACH = Math.sqrt(-2 * Math.log(Number.MIN_VALUE));
// Above this, y² − x² of distinct y and x is past exp's range, and y's split in twoProduct could overflow.
const SQUARE_SPLIT_BELOW = 2 ** 500;
// On a narrower interval φ is flat to below a unit, so its tails are linear, and its masses may be subnormal.
const FLAT_WIDTH = 2 ** -60;

/** The n-point Gauss–Legendre rule on [−1, 1]. */
function legendreRule(): GaussRule {
  const rule = gaussRule("legendre", NODES, 0);
  if (rule === null) throw new Error(`no ${NODES}-point Gauss–Legendre rule`);
  return rule;
}
const RULE = legendreRule();

/** φ(x), x² carried exactly and the constant outside the exponential, whose argument is then exact. */
function normalDensityExact(x: number): number {
  if (!(Math.abs(x) < DENSITY_REACH)) return 0;
  const [square, squareError] = twoProduct(x, x);
  return Math.exp(-HALF * square) * (1 - HALF * squareError) * INV_SQRT_2PI;
}

/** φ(x)/Q(x) = x + 1/(x + 2/(x + 3/(x + …))) for x ≥ FRACTION_FROM, the continued fraction summed from its deepest
 *  term; it is the hazard itself, so its reciprocal R need not be formed where R would be subnormal. */
function hazardFraction(x: number): number {
  const terms = Math.max(MIN_FRACTION_TERMS, Math.ceil(FRACTION_TERMS_SCALE / (x * x)));
  const depths = Array.from({ length: terms }, (_, index) => terms - index);
  return x + depths.reduce((inner, depth) => depth / (x + inner), 0);
}

/** R(x) = Q(x)/φ(x) for x ≥ 0. */
const millsAt = (x: number): number => (x < FRACTION_FROM ? normalCdf(-x) / normalDensityExact(x) : 1 / hazardFraction(x));

/** λ(x) = φ(x)/Q(x), the normal's hazard, for x ≥ 0. */
export const normalHazard = (x: number): number => (x < FRACTION_FROM ? 1 / millsAt(x) : hazardFraction(x));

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

/** H(x, y) = ln(Q(x)/Q(y)) = ∫ λ over [x, y] for 0 ≤ x ≤ y, finite; below FLAT_WIDTH it is (y − x)·λ(x), the width, which
 *  may be subnormal, never halved. */
export function cumulativeHazard(x: number, y: number): number {
  if (y - x < FLAT_WIDTH) return (y - x) * normalHazard(x);
  const ends = pieceEnds(x, y);
  return ends.slice(1).reduce((sum, end, index) => sum + pieceIntegral(ends[index] ?? x, end), 0);
}

/** (y² − x²)/2 as a pair for 0 ≤ x ≤ y, from the squares' exact pairs; past their range from (y − x)(y + x). */
function halfSquareGap(x: number, y: number): DoubleDouble {
  if (x === y) return { hi: 0, lo: 0 };
  if (y > SQUARE_SPLIT_BELOW) return { hi: HALF * (y - x) * (y + x), lo: 0 };
  const [ySquare, yError] = twoProduct(y, y);
  const [xSquare, xError] = twoProduct(x, x);
  const gap = ddAdd({ hi: ySquare, lo: yError }, { hi: -xSquare, lo: -xError });
  return { hi: HALF * gap.hi, lo: HALF * gap.lo };
}

/** e^(−e) for a pair e: the low part moves the exponential by a factor 1 − lo. */
const negativeExp = (exponent: DoubleDouble): number => Math.exp(-exponent.hi) * (1 - exponent.lo);

/** Q(y)/Q(x) for 0 ≤ x ≤ y, times `by` ≤ 1: the exponential, which may be subnormal, multiplies last. */
const scaledTailRatio = (x: number, y: number, by: number): number =>
  y === Number.POSITIVE_INFINITY ? 0 : negativeExp(halfSquareGap(x, y)) * ((millsAt(y) / millsAt(x)) * by);

/** Q(y)/Q(x) for 0 ≤ x ≤ y. */
export const tailRatio = (x: number, y: number): number => scaledTailRatio(x, y, 1);

/** 1 − Q(y)/Q(x) = (Q(x) − Q(y))/Q(x) for 0 ≤ x ≤ y: from H where the ratio is above ½ and the difference would cancel. */
function shareBetween(x: number, y: number): number {
  const ratio = tailRatio(x, y);
  return ratio > HALF ? -Math.expm1(-cumulativeHazard(x, y)) : 1 - ratio;
}

export interface Tails {
  cdf: number;
  sf: number;
}

/** share(x, y)/total: below FLAT_WIDTH the share is (y − x)·λ(x) to below a unit, so the width, which may be subnormal,
 *  is divided by the total before λ multiplies it. */
const shareOver = (x: number, y: number, total: number): number => (y - x < FLAT_WIDTH ? ((y - x) / total) * normalHazard(x) : shareBetween(x, y) / total);

/** CDF and SF at lo ≤ y ≤ hi on an interval past 0, each a ratio to Q(lo). */
function upperTails(y: number, lo: number, hi: number): Tails {
  const total = shareBetween(lo, hi);
  return { cdf: shareOver(lo, y, total), sf: scaledTailRatio(lo, y, shareOver(y, hi, total)) };
}

/** The share of Q(from) up to `to`, given ln(Q(to)/Q(from)) and, for where that ratio is near 1, H(from, to). */
const shareOfLog = (logRatio: number, hazard: () => number): number => {
  const ratio = Math.exp(logRatio);
  return ratio > HALF ? -Math.expm1(-hazard()) : 1 - ratio;
};

/** Whether [a, b] is narrow enough that the normal on it is uniform to below a unit. */
export const isFlatInterval = (a: number, b: number): boolean => b - a < FLAT_WIDTH;

/** (before + step/2)·λ over total, for a stretch on which λ is flat: each width, which may be subnormal, is divided by
 *  the total before it is multiplied. */
const narrowShare = (before: number, step: number, total: number, hazard: number): number => (before / total + HALF * (step / total)) * hazard;

const halfStepOf = (low: number, high: number): number => HALF * (high - low) * normalHazard(low);

/** ln(Q(m)/Q(lo)) for m halfway between adjacent doubles low < high: across one double λ is constant to rounding, so H
 *  to m is H to low plus half of λ(low) times their gap. */
function logRatioToMiddle(low: number, high: number, lo: number): number {
  const gap = halfSquareGap(lo, low);
  return -gap.hi - gap.lo + Math.log(normalHazard(lo) / normalHazard(low)) - halfStepOf(low, high);
}

/** The share of Q(lo) from lo to that middle, over total. */
function middleShareFromLo(low: number, high: number, lo: number, total: number): number {
  if (high - lo < FLAT_WIDTH) return narrowShare(low - lo, high - low, total, normalHazard(lo));
  return shareOfLog(logRatioToMiddle(low, high, lo), () => cumulativeHazard(lo, low) + halfStepOf(low, high)) / total;
}

/** The share of Q at that middle from it to hi, over total. */
function middleShareToHi(low: number, high: number, hi: number, total: number): number {
  if (hi - low < FLAT_WIDTH) return narrowShare(hi - high, high - low, total, normalHazard(low));
  const halfStep = halfStepOf(low, high);
  return shareOfLog(Math.log(tailRatio(high, hi)) - halfStep, () => cumulativeHazard(high, hi) + halfStep) / total;
}

/** CDF and SF at the point halfway between adjacent doubles low < high in [lo, hi], lo ≥ 0. */
function middleUpperTails(low: number, high: number, lo: number, hi: number): Tails {
  if (isFlatInterval(lo, hi)) return { cdf: narrowShare(low - lo, high - low, hi - lo, 1), sf: narrowShare(hi - high, high - low, hi - lo, 1) };
  const total = shareBetween(lo, hi);
  const toHi = middleShareToHi(low, high, hi, total);
  return { cdf: middleShareFromLo(low, high, lo, total), sf: Math.exp(logRatioToMiddle(low, high, lo)) * toHi };
}

/** The unit an interval's masses are counted in: its width where that is below 1, so that its parts' masses, however
 *  narrow, stay normal numbers. */
export const massUnit = (a: number, b: number): number => Math.min(1, b - a);

/** (Φ(c) − ½)/unit for c ≥ 0: below FLAT_WIDTH it is c·φ(0) to below a unit, c divided by the unit first. */
export const halfMassPer = (c: number, unit: number): number => (c < FLAT_WIDTH ? (c / unit) * INV_SQRT_2PI : (HALF * shareBetween(0, c)) / unit);

/** (Q(x) − Q(y))/unit for 0 ≤ x ≤ y, the same way, `unit` being the massUnit of an interval holding [x, y]; φ(x),
 *  which may be subnormal, multiplies last: the answer is within a few units, or one subnormal where it is that small. */
export function tailMassPer(x: number, y: number, unit: number): number {
  if (x === 0) return halfMassPer(y, unit);
  if (y - x < FLAT_WIDTH) return ((y - x) / unit) * normalDensityExact(x);
  return normalDensityExact(x) * (millsAt(x) * (shareBetween(x, y) / unit));
}

/** A part of an interval across 0, before + step/2 wide from `end` and narrower than FLAT_WIDTH, over the true total: φ
 *  is flat on it at φ(end), and its width, which may be subnormal, is divided first; a wider part's share as given. */
const narrowOr = (before: number, step: number, total: number, end: number, share: number): number =>
  before + step < FLAT_WIDTH ? narrowShare(before, step, total, normalDensityExact(end)) : share;

/** CDF and SF at a ≤ y ≤ b on an interval across 0, its masses summed from 0. */
function acrossZeroTails(y: number, a: number, b: number): Tails {
  const unit = massUnit(a, b);
  const [below, above] = [halfMassPer(-a, unit), halfMassPer(b, unit)];
  const lower = y <= 0 ? tailMassPer(-y, -a, unit) : below + halfMassPer(y, unit);
  const upper = y >= 0 ? tailMassPer(y, b, unit) : halfMassPer(-y, unit) + above;
  const total = (below + above) * unit;
  return { cdf: narrowOr(y - a, 0, total, a, lower / (below + above)), sf: narrowOr(b - y, 0, total, b, upper / (below + above)) };
}

/** CDF and SF at a ≤ y ≤ b by where y falls in [a, b], before any route turns them to rounding's leftovers. */
function routedTails(at: number, a: number, b: number): Tails {
  if (isFlatInterval(a, b)) return { cdf: (at - a) / (b - a), sf: (b - at) / (b - a) };
  if (a >= 0) return upperTails(at, a, b);
  if (b > 0) return acrossZeroTails(at, a, b);
  const mirror = upperTails(-at, -b, -a);
  return { cdf: mirror.sf, sf: mirror.cdf };
}

const unitClamped = (p: number): number => Math.min(1, Math.max(0, p));

/** The CDF and SF at y of the standard normal cut to [a, b], a < b; 0 and 1 outside it, and never past them. */
export function truncatedNormalTails(y: number, a: number, b: number): Tails {
  const { cdf, sf } = routedTails(Math.min(Math.max(y, a), b), a, b);
  return { cdf: unitClamped(cdf), sf: unitClamped(sf) };
}

/** ln of its density at y: on a half-line ln φ(y) − ln Q(lo) is −(y² − lo²)/2 + ln λ(lo), no large log formed. */
export function truncatedNormalLogDensity(y: number, a: number, b: number): number {
  if (isFlatInterval(a, b)) return -Math.log(b - a);
  if (a < 0 && b > 0) return -HALF * y * y - LOG_SQRT_2PI - Math.log(halfMassPer(-a, 1) + halfMassPer(b, 1));
  const [lo, hi, at] = a >= 0 ? [a, b, y] : [-b, -a, -y];
  const gap = halfSquareGap(lo, at);
  return -gap.hi - gap.lo + Math.log(normalHazard(lo)) - Math.log(shareBetween(lo, hi));
}

/** Across 0, the tails at the middle of adjacent low < high ≥ 0 from the upper half's own: its share from 0 and its
 *  part past the middle, each a share of that half's mass. */
function middleAcrossZeroTails(low: number, high: number, a: number, b: number): Tails {
  const half = middleUpperTails(low, high, 0, b);
  const unit = massUnit(a, b);
  const [below, above] = [halfMassPer(-a, unit), halfMassPer(b, unit)];
  const [step, total] = [high - low, (below + above) * unit];
  return {
    cdf: narrowOr(low - a, step, total, a, (below + above * half.cdf) / (below + above)),
    sf: narrowOr(b - high, step, total, b, (above * half.sf) / (below + above)),
  };
}

/** Tails at the middle of adjacent doubles, by where they fall, a mirror below 0. */
function routedMiddleTails(low: number, high: number, a: number, b: number): Tails {
  if (isFlatInterval(a, b)) return { cdf: narrowShare(low - a, high - low, b - a, 1), sf: narrowShare(b - high, high - low, b - a, 1) };
  if (low < 0) {
    const mirror = routedMiddleTails(-high, -low, -b, -a);
    return { cdf: mirror.sf, sf: mirror.cdf };
  }
  return a >= 0 ? middleUpperTails(low, high, a, b) : middleAcrossZeroTails(low, high, a, b);
}

/** A value bounded by the values at the ends of its step, which rounding apart could otherwise leave it outside. */
const between = (value: number, atLow: number, atHigh: number): number => Math.min(Math.max(value, atLow), atHigh);

/** The CDF and SF halfway between adjacent doubles low < high in [a, b], where neither is a double, so that the nearer
 *  of the two to a root between them can be told. */
export function truncatedNormalTailsAtMiddle(low: number, high: number, a: number, b: number): Tails {
  const middle = routedMiddleTails(low, high, a, b);
  const [atLow, atHigh] = [truncatedNormalTails(low, a, b), truncatedNormalTails(high, a, b)];
  return { cdf: between(middle.cdf, atLow.cdf, atHigh.cdf), sf: between(middle.sf, atHigh.sf, atLow.sf) };
}

/** (Φ − ½)/unit halfway between adjacent doubles low < high, signed. */
export function halfMassAtMiddlePer(low: number, high: number, unit: number): number {
  if (low < 0) return -halfMassAtMiddlePer(-high, -low, unit);
  const middle =
    high < FLAT_WIDTH ? narrowShare(low, high - low, unit, INV_SQRT_2PI) : (HALF * middleUpperTails(low, high, 0, Number.POSITIVE_INFINITY).cdf) / unit;
  return between(middle, halfMassPer(low, unit), halfMassPer(high, unit));
}

/** Below this a CDF is formed in logs: near the subnormals a measure carries too few digits to settle a root, and a
 *  share up to its interval's total from below them may still be rounded there. */
const LOG_FORM_BELOW = 2 ** -960;

// Narrow widths are scaled up by this exactly before they are halved or logged, so a subnormal step keeps its half.
const NARROW_SCALE = 2 ** 600;
const LOG_NARROW_SCALE = Math.log(NARROW_SCALE);

/** ln narrowShare(before, step, total, 1) for a part narrower than FLAT_WIDTH. */
const logNarrowShare = (before: number, step: number, total: number): number =>
  Math.log(before * NARROW_SCALE + HALF * (step * NARROW_SCALE)) - LOG_NARROW_SCALE - Math.log(total);

/** ln φ(x), x² carried as a pair. */
function logDensity(x: number): number {
  const [square, squareError] = twoProduct(x, x);
  return -HALF * square - HALF * squareError - LOG_SQRT_2PI;
}

/** ln of shareOver(x, y, total): a narrow share from its width's own log, which may be a subnormal's. */
const logShareOver = (x: number, y: number, total: number): number =>
  y - x < FLAT_WIDTH ? logNarrowShare(y - x, 0, total) + Math.log(normalHazard(x)) : Math.log(shareBetween(x, y) / total);

/** ln of upperTails' SF at lo ≤ y ≤ hi: the exponential's exponent kept rather than formed. */
function upperLogSf(y: number, lo: number, hi: number): number {
  const gap = halfSquareGap(lo, y);
  return -gap.hi - gap.lo + Math.log(millsAt(y) / millsAt(lo)) + logShareOver(y, hi, shareBetween(lo, hi));
}

/** ln of tailMassPer(x, y, unit), φ(x) as its log. */
function logTailMassPer(x: number, y: number, unit: number): number {
  if (x === 0) return Math.log(halfMassPer(y, unit));
  if (y - x < FLAT_WIDTH) return logNarrowShare(y - x, 0, unit) + logDensity(x);
  return logDensity(x) + Math.log(millsAt(x) * (shareBetween(x, y) / unit));
}

/** ln of the CDF at a ≤ y ≤ 0 on an interval across 0. */
function acrossZeroLogCdf(y: number, a: number, b: number): number {
  const unit = massUnit(a, b);
  const halves = halfMassPer(-a, unit) + halfMassPer(b, unit);
  if (y - a < FLAT_WIDTH) return logNarrowShare(y - a, 0, halves * unit) + logDensity(a);
  return logTailMassPer(-y, -a, unit) - Math.log(halves);
}

/** ln of the CDF at a ≤ y ≤ b by route, where the CDF is small: from the lower end, below 0 the mirror's SF. */
function routedLogCdf(at: number, a: number, b: number): number {
  if (isFlatInterval(a, b)) return logNarrowShare(at - a, 0, b - a);
  if (a >= 0) return logShareOver(a, at, shareBetween(a, b));
  if (at > 0) return Math.log(routedTails(at, a, b).cdf);
  return b > 0 ? acrossZeroLogCdf(at, a, b) : upperLogSf(-at, -b, -a);
}

/** ln of the CDF at y of the standard normal cut to [a, b], a < b, its digits kept where the CDF is subnormal. */
export function truncatedNormalLogCdf(y: number, a: number, b: number): number {
  const at = Math.min(Math.max(y, a), b);
  const plain = truncatedNormalTails(at, a, b).cdf;
  return plain >= LOG_FORM_BELOW ? Math.log(plain) : routedLogCdf(at, a, b);
}

/** ln of middleShareToHi(low, high, hi, total) times its total. */
function logMiddleShareToHi(low: number, high: number, hi: number, total: number): number {
  if (hi - low < FLAT_WIDTH) return logNarrowShare(hi - high, high - low, total) + Math.log(normalHazard(low));
  return Math.log(middleShareToHi(low, high, hi, total));
}

/** ln of middleUpperTails' SF, its exponential's exponent kept, for 0 ≤ lo ≤ low < high ≤ hi. */
function middleUpperLogSf(low: number, high: number, lo: number, hi: number): number {
  return logRatioToMiddle(low, high, lo) + logMiddleShareToHi(low, high, hi, shareBetween(lo, hi));
}

/** ln of middleAcrossZeroTails' SF for 0 ≤ low < high ≤ b, a < 0. */
function middleAcrossZeroLogSf(low: number, high: number, a: number, b: number): number {
  const unit = massUnit(a, b);
  const [below, above] = [halfMassPer(-a, unit), halfMassPer(b, unit)];
  if (b - low < FLAT_WIDTH) return logNarrowShare(b - high, high - low, (below + above) * unit) + logDensity(b);
  return Math.log(above / (below + above)) + middleUpperLogSf(low, high, 0, b);
}

/** ln of the CDF halfway between adjacent low < high, where it is small: from the lower end, below 0 the mirror's SF. */
function routedLogCdfAtMiddle(low: number, high: number, a: number, b: number): number {
  if (low >= 0) return Math.log(routedMiddleTails(low, high, a, b).cdf);
  if (b <= 0) return middleUpperLogSf(-high, -low, -b, -a);
  return middleAcrossZeroLogSf(-high, -low, -b, -a);
}

/** ln of the CDF halfway between adjacent doubles low < high in [a, b], held between its logs at the two. */
export function truncatedNormalLogCdfAtMiddle(low: number, high: number, a: number, b: number): number {
  const plain = truncatedNormalTailsAtMiddle(low, high, a, b).cdf;
  if (plain >= LOG_FORM_BELOW) return Math.log(plain);
  return between(routedLogCdfAtMiddle(low, high, a, b), truncatedNormalLogCdf(low, a, b), truncatedNormalLogCdf(high, a, b));
}
