/**
 * The root of a function of one variable that may fail, found as scipy finds it: Brent's method in a
 * sign-changing bracket (brentq, its C code step for step), or the secant method from a guess (what
 * root_scalar runs given only x0). Pure: a sampled function in, the root (or the failure) out.
 */

import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { unmetered, type WorkMeter } from "../workMeter";
import type { Sample } from "./lambda-quadrature-math";
import type { Read } from "./table-args";

// brentq's defaults: xtol, rtol (4ε) and maxiter.
export const BRENT_XTOL = 2e-12;
const BRENT_RTOL = 4 * Number.EPSILON;
const BRENT_ITERATIONS = 100;
// newton's secant defaults: the second point's offset, tol and maxiter.
const SECANT_OFFSET = 1e-4;
const SECANT_TOLERANCE = 1.48e-8;
const SECANT_ITERATIONS = 50;
// brentq's interpolation test: a step is taken when twice it is below min(previous step, 3·half-bracket − δ).
const STEP_SHARE = 2;
const BISECTION_SHARE = 3;

/** The function at `x`, told to the meter. */
function counted(f: Sample, x: number, meter: WorkMeter): Read<number> {
  meter(1);
  const value = f(x);
  return isSpreadsheetErrorValue(value) || Number.isFinite(value) ? value : NUM_ERROR;
}

/** brentq's state: the latest point, the previous one, the bracket's far end ("block"), and the last two steps. */
interface BrentState {
  pre: number;
  fpre: number;
  cur: number;
  fcur: number;
  blk: number;
  fblk: number;
  spre: number;
  scur: number;
}

/** The far end reset where the last two points straddle the root, then the point nearer zero taken as current. */
function rebracketed(state: BrentState): BrentState {
  const straddles = state.fpre !== 0 && state.fcur !== 0 && Math.sign(state.fpre) !== Math.sign(state.fcur);
  const step = state.cur - state.pre;
  const reset = straddles ? { ...state, blk: state.pre, fblk: state.fpre, spre: step, scur: step } : state;
  if (!(Math.abs(reset.fblk) < Math.abs(reset.fcur))) return reset;
  return { ...reset, pre: reset.cur, fpre: reset.fcur, cur: reset.blk, fcur: reset.fblk, blk: reset.cur, fblk: reset.fcur };
}

/** The interpolated step: the secant through the last two points, or inverse quadratic through all three. */
function interpolatedStep({ pre, fpre, cur, fcur, blk, fblk }: BrentState): number {
  if (pre === blk) return (-fcur * (cur - pre)) / (fcur - fpre);
  const [dpre, dblk] = [(fpre - fcur) / (pre - cur), (fblk - fcur) / (blk - cur)];
  return (-fcur * (fblk * dblk - fpre * dpre)) / (dblk * dpre * (fblk - fpre));
}

/** The next two steps (previous, current): the interpolated one when it is short enough, else bisection. */
function nextSteps(state: BrentState, delta: number, bisection: number): { spre: number; scur: number } {
  if (Math.abs(state.spre) > delta && Math.abs(state.fcur) < Math.abs(state.fpre)) {
    const tried = interpolatedStep(state);
    if (STEP_SHARE * Math.abs(tried) < Math.min(Math.abs(state.spre), BISECTION_SHARE * Math.abs(bisection) - delta)) return { spre: state.scur, scur: tried };
  }
  return { spre: bisection, scur: bisection };
}

function brentSteps(state: BrentState, f: Sample, xtol: number, meter: WorkMeter, left: number): Read<number> {
  if (left === 0) return NUM_ERROR;
  const current = rebracketed(state);
  const delta = (xtol + BRENT_RTOL * Math.abs(current.cur)) / 2;
  const bisection = (current.blk - current.cur) / 2;
  if (current.fcur === 0 || Math.abs(bisection) < delta) return current.cur;
  const steps = nextSteps(current, delta, bisection);
  const next = current.cur + (Math.abs(steps.scur) > delta ? steps.scur : bisection > 0 ? delta : -delta);
  const value = counted(f, next, meter);
  if (isSpreadsheetErrorValue(value)) return value;
  return brentSteps({ ...current, ...steps, pre: current.cur, fpre: current.fcur, cur: next, fcur: value }, f, xtol, meter, left - 1);
}

/** The root in [lower, upper] to within xtol + 4ε·|root|, as brentq finds it; #NUM! when f has the same sign
 *  at both ends or the search does not settle in 100 iterations. */
export function brentRoot(f: Sample, lower: number, upper: number, xtol = BRENT_XTOL, meter: WorkMeter = unmetered): Read<number> {
  const fpre = counted(f, lower, meter);
  if (isSpreadsheetErrorValue(fpre)) return fpre;
  const fcur = counted(f, upper, meter);
  if (isSpreadsheetErrorValue(fcur)) return fcur;
  if (fpre === 0) return lower;
  if (fcur === 0) return upper;
  if (Math.sign(fpre) === Math.sign(fcur)) return NUM_ERROR;
  return brentSteps({ pre: lower, fpre, cur: upper, fcur, blk: 0, fblk: 0, spre: 0, scur: 0 }, f, xtol, meter, BRENT_ITERATIONS);
}

interface SecantPair {
  p0: number;
  q0: number;
  p1: number;
  q1: number;
}

/** Where the line through the pair crosses zero, written as newton writes it for the smaller ratio. */
const secantPoint = ({ p0, q0, p1, q1 }: SecantPair): number =>
  Math.abs(q1) > Math.abs(q0) ? ((-q0 / q1) * p1 + p0) / (1 - q0 / q1) : ((-q1 / q0) * p0 + p1) / (1 - q1 / q0);

function secantSteps(pair: SecantPair, f: Sample, meter: WorkMeter, left: number): Read<number> {
  // Equal values leave no line to follow: newton answers their midpoint but reports no convergence.
  if (left === 0 || pair.q1 === pair.q0) return NUM_ERROR;
  const next = secantPoint(pair);
  if (!Number.isFinite(next)) return NUM_ERROR;
  if (Math.abs(next - pair.p1) <= SECANT_TOLERANCE) return next;
  const value = counted(f, next, meter);
  if (isSpreadsheetErrorValue(value)) return value;
  return secantSteps({ p0: pair.p1, q0: pair.q1, p1: next, q1: value }, f, meter, left - 1);
}

/** The root the secant method reaches from `guess`, the second point guess·(1 + 1e-4) ± 1e-4, settled when a
 *  step moves it by at most 1.48e-8, as root_scalar(x0=guess) does; #NUM! after 50 steps. */
export function secantRoot(f: Sample, guess: number, meter: WorkMeter = unmetered): Read<number> {
  const scaled = guess * (1 + SECANT_OFFSET);
  const second = scaled + (scaled >= 0 ? SECANT_OFFSET : -SECANT_OFFSET);
  const q0 = counted(f, guess, meter);
  if (isSpreadsheetErrorValue(q0)) return q0;
  const q1 = counted(f, second, meter);
  if (isSpreadsheetErrorValue(q1)) return q1;
  const pair = Math.abs(q1) < Math.abs(q0) ? { p0: second, q0: q1, p1: guess, q1: q0 } : { p0: guess, q0, p1: second, q1 };
  return secantSteps(pair, f, meter, SECANT_ITERATIONS);
}
