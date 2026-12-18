/**
 * Whether beta posteriors from these trial counts take the large-count routes: failures counted before the prior, and
 * `beta-quadrature-large-count-math.ts`. Fewer trials are answered as they were before those routes existed. Pure.
 */

import { PLACED_SPACINGS } from "./beta-quadrature-large-count-math";

// A compatibility cutoff, not a bound for every prior: an all-success flat-prior posterior spreads about 1/n, PLACED_SPACINGS spacings here.
export const LARGE_COUNT = 1 / (Number.EPSILON * PLACED_SPACINGS);

export const isLargeCount = (...trials: readonly number[]): boolean => trials.some((count) => count >= LARGE_COUNT);
