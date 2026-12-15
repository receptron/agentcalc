/**
 * MINPACK-2's line search dcsrch with its step rule dcstep, as scipy's L-BFGS-B calls them: from a start's value
 * and slope, each trial step's value and slope give the next trial, until the strong Wolfe conditions hold or one
 * of its warnings stops it, both of which accept the step last tried. One rule is added: a value or a step that is
 * not a finite number (a failed evaluation) bisects the bracket. Pure.
 */

/** A step along the search direction, the value there and the slope along the direction. */
export interface StepSample {
  step: number;
  value: number;
  slope: number;
}

/** dcsrch's ftol, gtol and xtol, and its step limits. */
export interface DcsrchLimits {
  ftol: number;
  gtol: number;
  xtol: number;
  stpmin: number;
  stpmax: number;
}

/** dcsrch's saved state: the best step (stx), the other end (sty), the interval limits and the next trial. */
export interface DcsrchState {
  bracketed: boolean;
  stage: 1 | 2;
  start: StepSample;
  gtest: number;
  width: number;
  width1: number;
  best: StepSample;
  other: StepSample;
  stmin: number;
  stmax: number;
  step: number;
}

export type DcsrchOutcome = { done: true } | { done: false; state: DcsrchState };

const XTRAPL = 1.1;
const XTRAPU = 4;
const P5 = 0.5;
const P66 = 0.66;
const CUBIC = 3;

/** dcsrch's START: the state before the first trial at `step`. */
export function dcsrchStart(start: { value: number; slope: number }, step: number, limits: DcsrchLimits): DcsrchState {
  const origin = { step: 0, value: start.value, slope: start.slope };
  const width = limits.stpmax - limits.stpmin;
  return {
    bracketed: false,
    stage: 1,
    start: origin,
    gtest: limits.ftol * start.slope,
    width,
    width1: width / P5,
    best: origin,
    other: origin,
    stmin: 0,
    stmax: step + XTRAPU * step,
    step,
  };
}

/** The cubic's θ and scale s through two samples, as dcstep forms them. */
function cubicParts(a: StepSample, b: StepSample): { theta: number; s: number } {
  const theta = (CUBIC * (a.value - b.value)) / (b.step - a.step) + a.slope + b.slope;
  return { theta, s: Math.max(Math.abs(theta), Math.abs(a.slope), Math.abs(b.slope)) };
}

/** dcstep's first case: a higher value; the cubic step, or halfway to the quadratic one, toward the best step. */
function higherValueStep(x: StepSample, p: StepSample): number {
  const { theta, s } = cubicParts(x, p);
  const root = s * Math.sqrt((theta / s) ** 2 - (x.slope / s) * (p.slope / s));
  const gamma = p.step < x.step ? -root : root;
  const r = (gamma - x.slope + theta) / (gamma - x.slope + gamma + p.slope);
  const cubic = x.step + r * (p.step - x.step);
  const quadratic = x.step + (x.slope / ((x.value - p.value) / (p.step - x.step) + x.slope) / 2) * (p.step - x.step);
  return Math.abs(cubic - x.step) < Math.abs(quadratic - x.step) ? cubic : cubic + (quadratic - cubic) / 2;
}

/** dcstep's second case: the slope changes sign; the cubic or the secant step, whichever is further from p. */
function signChangeStep(x: StepSample, p: StepSample): number {
  const { theta, s } = cubicParts(x, p);
  const root = s * Math.sqrt((theta / s) ** 2 - (x.slope / s) * (p.slope / s));
  const gamma = p.step > x.step ? -root : root;
  const r = (gamma - p.slope + theta) / (gamma - p.slope + gamma + x.slope);
  const cubic = p.step + r * (x.step - p.step);
  const secant = p.step + (p.slope / (p.slope - x.slope)) * (x.step - p.step);
  return Math.abs(cubic - p.step) > Math.abs(secant - p.step) ? cubic : secant;
}

/** dcstep's third case: the slope keeps its sign and shrinks; the cubic step when the cubic tends to infinity along
 *  the step, else the far limit, against the secant step. */
function shrinkingSlopeStep(x: StepSample, y: StepSample, p: StepSample, state: DcsrchState): number {
  const { theta, s } = cubicParts(x, p);
  const root = s * Math.sqrt(Math.max(0, (theta / s) ** 2 - (x.slope / s) * (p.slope / s)));
  const gamma = p.step > x.step ? -root : root;
  const r = (gamma - p.slope + theta) / (gamma + (x.slope - p.slope) + gamma);
  const far = p.step > x.step ? state.stmax : state.stmin;
  const cubic = r < 0 && gamma !== 0 ? p.step + r * (x.step - p.step) : far;
  const secant = p.step + (p.slope / (p.slope - x.slope)) * (x.step - p.step);
  if (!state.bracketed) return Math.max(state.stmin, Math.min(state.stmax, Math.abs(cubic - p.step) > Math.abs(secant - p.step) ? cubic : secant));
  const nearer = Math.abs(cubic - p.step) < Math.abs(secant - p.step) ? cubic : secant;
  const bound = p.step + P66 * (y.step - p.step);
  return p.step > x.step ? Math.min(bound, nearer) : Math.max(bound, nearer);
}

/** dcstep's fourth case: the slope keeps its sign and does not shrink; the cubic step toward the other end when
 *  bracketed, else the far limit. */
function steepeningStep(x: StepSample, y: StepSample, p: StepSample, state: DcsrchState): number {
  if (!state.bracketed) return p.step > x.step ? state.stmax : state.stmin;
  const { theta, s } = cubicParts(p, y);
  const root = s * Math.sqrt((theta / s) ** 2 - (y.slope / s) * (p.slope / s));
  const gamma = p.step > y.step ? -root : root;
  const r = (gamma - p.slope + theta) / (gamma - p.slope + gamma + y.slope);
  return p.step + r * (y.step - p.step);
}

/** dcstep: the next step from the best and other samples and the trial p, and the interval they leave. */
function dcstep(x: StepSample, y: StepSample, p: StepSample, state: DcsrchState): { best: StepSample; other: StepSample; step: number; bracketed: boolean } {
  const sgnd = p.slope * Math.sign(x.slope);
  if (p.value > x.value) return { best: x, other: p, step: higherValueStep(x, p), bracketed: true };
  if (sgnd < 0) return { best: p, other: x, step: signChangeStep(x, p), bracketed: true };
  const step = Math.abs(p.slope) < Math.abs(x.slope) ? shrinkingSlopeStep(x, y, p, state) : steepeningStep(x, y, p, state);
  return { best: p, other: y, step, bracketed: state.bracketed };
}

/** Whether dcsrch stops at the trial: the strong Wolfe conditions, or one of its warnings. */
function stopsAt(state: DcsrchState, p: StepSample, ftest: number, limits: DcsrchLimits): boolean {
  const { bracketed, stmin, stmax, gtest } = state;
  if (bracketed && (p.step <= stmin || p.step >= stmax || stmax - stmin <= limits.xtol * stmax)) return true;
  if (p.step === limits.stpmax && p.value <= ftest && p.slope <= gtest) return true;
  if (p.step === limits.stpmin && (p.value > ftest || p.slope >= gtest)) return true;
  return p.value <= ftest && Math.abs(p.slope) <= limits.gtol * -state.start.slope;
}

/** A sample less the sufficient-decrease line, dcsrch's modified function in its first stage; and back. */
const lessLine = (sample: StepSample, gtest: number, sign: 1 | -1): StepSample => ({
  step: sample.step,
  value: sample.value - sign * sample.step * gtest,
  slope: sample.slope - sign * gtest,
});

/** dcstep on the samples, through the modified function where dcsrch uses it. */
function stepped(state: DcsrchState, p: StepSample, ftest: number): ReturnType<typeof dcstep> {
  const modified = state.stage === 1 && p.value <= state.best.value && p.value > ftest;
  if (!modified) return dcstep(state.best, state.other, p, state);
  const less = (sample: StepSample): StepSample => lessLine(sample, state.gtest, 1);
  const result = dcstep(less(state.best), less(state.other), less(p), state);
  return { ...result, best: lessLine(result.best, state.gtest, -1), other: lessLine(result.other, state.gtest, -1) };
}

/** The trial after dcstep's: bisected when the bracket shrinks too slowly or the step is no finite number, kept
 *  within the limits, and back to the best step where rounding leaves no room. */
function nextTrial(state: DcsrchState, result: ReturnType<typeof dcstep>, limits: DcsrchLimits): DcsrchState {
  const { best, other, bracketed } = result;
  const spread = Math.abs(other.step - best.step);
  const bisect = bracketed && (spread >= P66 * state.width1 || !Number.isFinite(result.step));
  const raw = bisect ? best.step + P5 * (other.step - best.step) : result.step;
  const [width, width1] = bracketed ? [spread, state.width] : [state.width, state.width1];
  const stmin = bracketed ? Math.min(best.step, other.step) : raw + XTRAPL * (raw - best.step);
  const stmax = bracketed ? Math.max(best.step, other.step) : raw + XTRAPU * (raw - best.step);
  const clampedStep = Math.min(Math.max(raw, limits.stpmin), limits.stpmax);
  const stuck = bracketed && (clampedStep <= stmin || clampedStep >= stmax || stmax - stmin <= limits.xtol * stmax);
  return { ...state, best, other, bracketed, width, width1, stmin, stmax, step: stuck ? best.step : clampedStep };
}

/** dcsrch after the trial at state.step gave `at`: done, or the state for the next trial. */
export function dcsrchNext(state: DcsrchState, at: { value: number; slope: number }, limits: DcsrchLimits): DcsrchOutcome {
  const p = { step: state.step, value: Number.isFinite(at.value) ? at.value : Infinity, slope: Number.isFinite(at.value) ? at.slope : 0 };
  const ftest = state.start.value + p.step * state.gtest;
  const stage = state.stage === 1 && p.value <= ftest && p.slope >= 0 ? 2 : state.stage;
  const current = { ...state, stage };
  if (stopsAt(current, p, ftest, limits)) return { done: true };
  return { done: false, state: nextTrial(current, stepped(current, p, ftest), limits) };
}
