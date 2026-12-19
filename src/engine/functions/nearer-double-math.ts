/**
 * The rounding decision for a root known to lie `offset` from a double z, with |offset| under a unit of z: z itself,
 * or its neighbour on the offset's side where the root is past halfway to it. Pure.
 */

import { nextAfter } from "./double-double-math";

/** z or its neighbour towards z + offset, whichever is nearer z + offset. */
export function nearerDouble(z: number, offset: number): number {
  if (offset === 0) return z;
  const neighbour = nextAfter(z, offset);
  return Math.abs(offset) > Math.abs(neighbour - z) / 2 ? neighbour : z;
}
