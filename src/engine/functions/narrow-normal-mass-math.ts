/**
 * log ∫ₐᵇ φ for an interval narrow enough that the density barely moves across it: log(b − a) + log φ(m), m the
 * midpoint, h = (b − a)/2. With φ(m + t) = φ(m)·eᵘ, u = −mt − t²/2, |u| ≤ U = |m|h + h²/2 on |t| ≤ h, and
 * eᵘ = 1 + u + r with |r| ≤ U²·e^U/2; u's mean over [−h, h] is −h²/6, as mt is odd. So the mass is 2h·φ(m)·(1 + ε),
 * |ε| ≤ h²/6 + U²·e^U/2, and the midpoint form is taken where that is at most NARROW_SHARE. There Φ(b) − Φ(a) would
 * cancel all but a share of about h of Φ's digits, or round to 0. Pure.
 */

const LOG_SQRT_2PI = 0.5 * Math.log(2 * Math.PI);
// A quarter of a unit of the mass: the midpoint form is then as accurate as its own rounding.
export const NARROW_SHARE = 2 ** -55;

/** The bound on |ε|, the midpoint form's relative error, for half-width `half` about `middle`. */
export function midpointMassError(middle: number, half: number): number {
  const reach = Math.abs(middle) * half + (half * half) / 2;
  return (half * half) / 6 + (reach * reach * Math.exp(reach)) / 2;
}

/** log(Φ(b) − Φ(a)) as log(b − a) + log φ((a + b)/2) for a < b where that is within NARROW_SHARE; undefined elsewhere. */
export function narrowLogMass(a: number, b: number): number | undefined {
  const half = (b - a) / 2;
  const middle = a + half;
  if (!(half > 0) || !(midpointMassError(middle, half) <= NARROW_SHARE)) return undefined;
  return Math.log(b - a) - (middle * middle) / 2 - LOG_SQRT_2PI;
}
