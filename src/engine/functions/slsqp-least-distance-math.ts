/** When scipy's least-distance step cannot resolve its denominator. Pure. */

// scipy's ldp divides by fac = 1 − hᵀy, exactly 1/(1 + ‖z‖²) for z the least-distance solution, and stops with mode 4
// where (1 + fac) − 1 is not positive; its dot product and NNLS round hᵀy by a few ε for each coordinate.
const DENOMINATOR_ROUNDING_SHARE = 4 * Number.EPSILON;

/** Whether fac for a least-distance solution of squared norm `distanceSquared`, over `coordinates`, lies within the
 *  rounding that can take scipy's computed fac to 0: scipy can then stop with mode 4 before any step. */
export function isLeastDistanceUnresolved(distanceSquared: number, coordinates: number): boolean {
  // A distance that is not a number cannot show the denominator resolved; a rounded negative one is 0.
  if (Number.isNaN(distanceSquared)) return true;
  return 1 / (1 + Math.max(distanceSquared, 0)) <= DENOMINATOR_ROUNDING_SHARE * (coordinates + 1);
}
