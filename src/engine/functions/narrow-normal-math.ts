/**
 * The standard normal on an interval [a, b] narrow enough that the density barely moves across it, in one scaled
 * form for its mass, density, CDF, SF and quantile. With m the midpoint, h = (b − a)/2 and y = m + hs, φ(y) = φ(m)·g(s),
 * g(s) = e^(−cs − ds²), c = mh, d = h²/2; on |s| ≤ 1, |cs + ds²| ≤ U = |c| + d and g = 1 − cs − ds² + r, |r| ≤ U²e^U/2.
 *   - Mass: ∫g = 2(1 + ε), the odd cs cancelling, |ε| ≤ h²/6 + U²e^U/2 (midpointMassError). Taken for the whole
 *     interval where that is at most NARROW_SHARE, where Φ(b) − Φ(a) would cancel all but a share of about h of Φ's
 *     digits, or round to 0.
 *   - Density: log φ(y) − log(mass) is −(y − m)(y + m)/2 − log(b − a) − log(1 + ε), the midpoint carried as a pair,
 *     exact but where halving a subnormal sum rounds (on [0, 2^-1074] it is 0), so no log near −m²/2 is subtracted
 *     from another.
 *   - CDF at u = (y − a)/(b − a): ∫ from −1 of 1 − cs, over 2, is u + c·u·v, v = 1 − u, the tilt the mass cancels but a
 *     sub-interval does not. The dropped terms are at most 2u·(h²/2 + U²e^U/2) on top, under 2^-52 of u where the mass
 *     is taken; the SF is v − c·u·v alike, each a quotient of differences that do not cancel.
 *   - Quantile: u = q − c·q·(1 − q) inverts u + c·u·v but for c²/4·|1 − 2q|, so with the CDF's dropped d-term it is
 *     within a unit of the exact quantile plus (b − a)·((c²/4 + d/6)·|1 − 2q| + 2U²e^U + 2^-52·|c|·q(1 − q)), the
 *     last the tilt term's own rounding. y = a + q·b − q·a is summed by two cascades of TwoSum and a final sum, which
 *     leave under 2^-140 of |a| + |b| however a and b cancel, so either end serves. TwoProduct's pair is exact only
 *     while the product's rounding error stays above the subnormals, so a and b below 1 are first scaled together by
 *     2^k, exactly, to put the larger near [1, 2), just below 1 where log2 rounds up; a product that still underflows,
 *     q near 2^-1074, loses up to half a subnormal of the scaled sum, and y is unscaled by one multiplication, rounding
 *     once. The tilt term is taken at the same scale.
 * Pure.
 */

import { twoProduct, twoSum } from "./double-double-math";

// A quarter of a unit of the mass: the midpoint form is then as accurate as its own rounding.
export const NARROW_SHARE = 2 ** -55;
// Cascades of TwoSum before the final sum: each squares the relative error left on the terms' magnitudes.
const SUM_CASCADES = 2;

/** [a, b] with its width, its midpoint as a pair (exact but for halving's rounding), and its tilt c = mh. */
export interface NarrowNormal {
  a: number;
  b: number;
  width: number;
  middle: number;
  middleLow: number;
  tilt: number;
}

/** The bound on |ε|, the midpoint form's relative error, for half-width `half` about `middle`. */
export function midpointMassError(middle: number, half: number): number {
  const reach = Math.abs(middle) * half + (half * half) / 2;
  return (half * half) / 6 + (reach * reach * Math.exp(reach)) / 2;
}

/** The scaled form of [a, b] where its mass is within NARROW_SHARE; undefined elsewhere, or unless a < b. */
export function narrowNormal(a: number, b: number): NarrowNormal | undefined {
  if (!(b > a)) return undefined;
  const width = b - a;
  const [sum, sumLow] = twoSum(a, b);
  const [middle, middleLow] = [sum / 2, sumLow / 2];
  if (!(midpointMassError(middle, width / 2) <= NARROW_SHARE)) return undefined;
  return { a, b, width, middle, middleLow, tilt: (middle * width) / 2 };
}

/** The log-density at y on the interval, relative to its mass. */
export function narrowLogDensity({ width, middle, middleLow }: NarrowNormal, y: number): number {
  const fromMiddle = y - middle - middleLow;
  return (-fromMiddle * (y + middle + middleLow)) / 2 - Math.log(width);
}

/** P(Y ≤ y) on the interval. */
export function narrowCdf({ a, b, width, tilt }: NarrowNormal, y: number): number {
  if (!(y > a)) return 0;
  if (!(y < b)) return 1;
  const [below, above] = [(y - a) / width, (b - y) / width];
  return below + tilt * below * above;
}

/** P(Y > y) on the interval. */
export function narrowSf({ a, b, width, tilt }: NarrowNormal, y: number): number {
  if (!(y > a)) return 1;
  if (!(y < b)) return 0;
  const [below, above] = [(y - a) / width, (b - y) / width];
  return above - tilt * below * above;
}

/** One pass of TwoSum down the terms: the same exact sum, the rounding errors left behind the running total. */
function cascade(terms: readonly number[]): number[] {
  const { total, errors } = terms.reduce<{ total: number; errors: number[] }>(
    (state, term) => {
      const [next, error] = twoSum(state.total, term);
      return { total: next, errors: [...state.errors, error] };
    },
    { total: 0, errors: [] },
  );
  return [...errors, total];
}

/** The sum of the terms to within a unit of it, Ogita, Rump and Oishi's SumK. */
function accurateSum(terms: readonly number[]): number {
  const cascaded = Array.from({ length: SUM_CASCADES }).reduce<number[]>((current) => cascade(current), [...terms]);
  return cascaded.reduce((total, term) => total + term, 0);
}

/** The power of two that brings the larger of |a|, |b| up to about [1, 2) where it is below 1, log2's rounding aside. */
function scaleExponent(a: number, b: number): number {
  const largest = Math.max(Math.abs(a), Math.abs(b));
  return largest < 1 ? -Math.floor(Math.log2(largest)) : 0;
}

/** x·2^k, in two exact steps, since 2^k alone overflows past k = 1023. */
const scaledUp = (x: number, k: number): number => x * 2 ** Math.floor(k / 2) * 2 ** Math.ceil(k / 2);

/** The y with P(Y ≤ y) = q: a + q·b − q·a less the tilt's share, a and b scaled together so both products are
 *  exact pairs short of underflow. */
export function narrowQuantile({ a, b, width, tilt }: NarrowNormal, q: number): number {
  const k = scaleExponent(a, b);
  const [low, high] = [scaledUp(a, k), scaledUp(b, k)];
  const [towardHi, towardLo] = twoProduct(q, high);
  const [awayHi, awayLo] = twoProduct(q, -low);
  const tiltShare = -tilt * q * (1 - q) * scaledUp(width, k);
  return accurateSum([low, towardHi, awayHi, towardLo, awayLo, tiltShare]) * 2 ** -k;
}
