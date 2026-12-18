/**
 * Whether beta posteriors from these trial counts take the large-count routes: failures counted before the prior, and
 * `beta-quadrature-large-count-math.ts`. Fewer trials are answered as they were before those routes existed. Pure.
 */

import { PLACED_SPACINGS } from "./beta-quadrature-large-count-math";

// Fewer trials, with prior shapes of at least 1, spread a posterior over PLACED_SPACINGS spacings or more about its mean.
export const LARGE_COUNT = 1 / (Number.EPSILON * PLACED_SPACINGS);

export const isLargeCount = (...trials: readonly number[]): boolean => trials.some((count) => count >= LARGE_COUNT);
