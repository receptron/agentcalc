/**
 * The standard normal on an interval [a, b] narrow enough that the density barely moves across it, in one scaled
 * form for its mass, CDF, SF and quantile. With m the midpoint, h = (b − a)/2 and y = m + hs, φ(y) = φ(m)·g(s),
 * g(s) = e^(−cs − ds²), c = mh, d = h²/2; on |s| ≤ 1, |cs + ds²| ≤ U = |c| + d and g = 1 − cs − ds² + r, |r| ≤ U²e^U/2.
 *   - Mass: ∫g = 2(1 + ε), the odd cs cancelling, |ε| ≤ h²/6 + U²e^U/2 (midpointMassError). Taken where that is at most
 *     NARROW_SHARE, where Φ(b) − Φ(a) would cancel all but a share of about h of Φ's digits, or round to 0.
 *   - CDF at u = (y − a)/(b − a): ∫ from −1 of 1 − cs, over 2, is u + c·u·v, v = 1 − u, the tilt the mass cancels but a
 *     sub-interval does not. The dropped terms are at most 2u·(h²/2 + U²e^U/2) on top, under 2^-52 of u where the mass
 *     is taken; the SF is v − c·u·v alike.
 *   - Quantile: u = q − c·q·(1 − q) inverts u + c·u·v but for c²/4·|1 − 2q|, so with the CDF's dropped d-term it is
 *     within a unit of the exact quantile plus (b − a)·((c²/4 + d/6)·|1 − 2q| + 2U²e^U); y = a + q(b − a) −
 *     c·q(1 − q)(b − a) is summed compensated, so a and b of opposite sign do not cancel its digits.
 * Pure.
 */

import { twoProduct, twoSum } from "./double-double-math";

const LOG_SQRT_2PI = 0.5 * Math.log(2 * Math.PI);
// A quarter of a unit of the mass: the midpoint form is then as accurate as its own rounding.
export const NARROW_SHARE = 2 ** -55;

/** [a, b] with its width and tilt c = mh, the form's one shape. */
export interface NarrowNormal {
  a: number;
  b: number;
  width: number;
  tilt: number;
  logMass: number;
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
  const half = width / 2;
  const middle = a + half;
  if (!(midpointMassError(middle, half) <= NARROW_SHARE)) return undefined;
  return { a, b, width, tilt: middle * half, logMass: Math.log(width) - (middle * middle) / 2 - LOG_SQRT_2PI };
}

/** log(Φ(b) − Φ(a)) as log(b − a) + log φ((a + b)/2) where that is within NARROW_SHARE; undefined elsewhere. */
export const narrowLogMass = (a: number, b: number): number | undefined => narrowNormal(a, b)?.logMass;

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

/** The y with P(Y ≤ y) = q, a + q(b − a) less the tilt's share, summed compensated. */
export function narrowQuantile({ a, b, width, tilt }: NarrowNormal, q: number): number {
  const [widthHi, widthLo] = twoSum(b, -a);
  const [stepHi, stepLo] = twoProduct(q, widthHi);
  const [sumHi, sumLo] = twoSum(a, stepHi);
  return sumHi + (sumLo + stepLo + q * widthLo - tilt * q * (1 - q) * width);
}
