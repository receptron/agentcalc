/**
 * The sweep loop the Jacobi methods of eigen-math.ts and svd-math.ts share, and its bound.
 */

// Jacobi's off-diagonal entries shrink quadratically once small, so a converging matrix needs far fewer
// sweeps than this; it only bounds the work.
const MAX_SWEEPS = 100;

/** The sweeps a decomposition has run, counted for a test that passes its own. */
export interface SweepWork {
  sweeps: number;
}

/** Runs `sweep` until one rotates nothing, or the limit; false when the limit is reached first. */
export function sweepUntilSettled(sweep: () => boolean, work: SweepWork): boolean {
  return Array.from({ length: MAX_SWEEPS }).some(() => {
    work.sweeps += 1;
    return !sweep();
  });
}
