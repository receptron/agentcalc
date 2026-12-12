/**
 * How long the QR iteration of general-eigen-math.ts works on one eigenvalue or pair before giving up, and when
 * it takes an exceptional shift, as LAPACK's dlahqr (numpy's eig) budgets them: 30·max(10, n) steps between
 * deflations, and an exceptional shift after every 10 steps without one. EISPACK's 30 steps, with exceptional
 * shifts only at 10 and 20, give up on matrices geev solves. Pure.
 */

const STEPS_PER_ROW = 30;
const SMALLEST_ROWS = 10;
const EXCEPTIONAL_EVERY = 10;

/** The steps allowed between deflations for an n×n matrix. */
export const maxQrSteps = (size: number): number => STEPS_PER_ROW * Math.max(SMALLEST_ROWS, size);

/** Whether the step after `steps` idle ones takes an exceptional shift. */
export const isExceptionalStep = (steps: number): boolean => steps > 0 && steps % EXCEPTIONAL_EVERY === 0;
