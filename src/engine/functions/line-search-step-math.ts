/**
 * The next trial step of MINPACK-2's dcstep, which scipy's L-BFGS-B line search (dcsrch) calls, in the cases a
 * lengthening reaches: the minimum not yet bracketed, the value lower than at the best step so far, and the slope
 * keeping its sign. Pure.
 */

/** A step along the search direction, the value there and the slope along the direction. */
export interface StepSample {
  step: number;
  value: number;
  slope: number;
}

/** dcsrch's limits on the next step while nothing is bracketed. */
export interface StepRange {
  lower: number;
  upper: number;
}

// dcsrch's xtrapl and xtrapu: an unbracketed step goes at least 1.1 and at most 4 times the last step's length further.
const EXTRAPOLATE_LEAST = 1.1;
const EXTRAPOLATE_MOST = 4;
const CUBIC = 3;

/** dcsrch's limits for the step after `latest`, measured from the best step before it. */
export const extrapolationRange = (best: number, latest: number): StepRange => ({
  lower: latest + EXTRAPOLATE_LEAST * (latest - best),
  upper: latest + EXTRAPOLATE_MOST * (latest - best),
});

/** dcstep's cubic step: the cubic's minimiser when the cubic tends to infinity along the step, else the far limit. */
function cubicStep(best: StepSample, latest: StepSample, range: StepRange): number {
  const theta = (CUBIC * (best.value - latest.value)) / (latest.step - best.step) + best.slope + latest.slope;
  const s = Math.max(Math.abs(theta), Math.abs(best.slope), Math.abs(latest.slope));
  const root = s * Math.sqrt(Math.max(0, (theta / s) ** 2 - (best.slope / s) * (latest.slope / s)));
  const gamma = latest.step > best.step ? -root : root;
  const ratio = (gamma - latest.slope + theta) / (gamma + (best.slope - latest.slope) + gamma);
  if (ratio < 0 && gamma !== 0) return latest.step + ratio * (best.step - latest.step);
  return latest.step > best.step ? range.upper : range.lower;
}

/** dcstep's next step when unbracketed (its cases 3 and 4): with the slope's size growing, the far limit; else the
 *  cubic or the secant step, whichever goes further, within the range. */
export function extrapolatedStep(best: StepSample, latest: StepSample, range: StepRange): number {
  if (Math.abs(latest.slope) >= Math.abs(best.slope)) return latest.step > best.step ? range.upper : range.lower;
  const cubic = cubicStep(best, latest, range);
  const secant = latest.step + (latest.slope / (latest.slope - best.slope)) * (best.step - latest.step);
  const chosen = Math.abs(cubic - latest.step) > Math.abs(secant - latest.step) ? cubic : secant;
  return Math.max(range.lower, Math.min(range.upper, chosen));
}
