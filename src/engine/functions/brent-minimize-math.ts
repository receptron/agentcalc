/**
 * The minimum of a function of one variable, found as scipy's minimize_scalar finds it: Brent's method in a
 * bracket grown downhill from (0, 1) (`bracket` and `Brent.optimize`, step for step), or the bounded method in
 * [lower, upper] (`_minimize_scalar_bounded`, fminbound's algorithm). Pure: an objective in, the minimum (or
 * #NUM! when there is none to find) out. The objective answers +∞ wherever it has no number.
 */

import { NUM_ERROR } from "../spreadsheet-errors";
import type { Read } from "./table-args";

export type Objective = (x: number) => number;

export interface ScalarMinimum {
  x: number;
  value: number;
}

// bracket's golden growth, its floor for a parabola's denominator, how far past xc a parabola may reach, and its iteration limit.
const GOLD = 1.618034;
const VERY_SMALL = 1e-21;
const GROW_LIMIT = 110;
const BRACKET_ITERATIONS = 1000;
// Brent's golden-section share, absolute tolerance floor and iteration limit.
const GOLDEN_SECTION = 0.381966;
const MIN_TOLERANCE = 1e-11;
const BRENT_ITERATIONS = 500;
// fminbound's golden mean, √ε as it writes it, and its evaluation limit.
const GOLDEN_MEAN = 0.5 * (3 - Math.sqrt(5));
const SQRT_EPSILON = Math.sqrt(2.2e-16);
const BOUNDED_EVALUATIONS = 500;
const HALF = 0.5;
const THIRD = 3;

interface Triple {
  xa: number;
  xb: number;
  xc: number;
  fa: number;
  fb: number;
  fc: number;
}

interface BracketStep {
  triple: Triple;
  done: boolean;
}

/** The first three points: 0 and 1 ordered downhill, and a golden step past the lower. */
function bracketStart(f: Objective): Triple {
  const [f0, f1] = [f(0), f(1)];
  const [xa, xb, fa, fb] = f0 < f1 ? [1, 0, f1, f0] : [0, 1, f0, f1];
  const xc = xb + GOLD * (xb - xa);
  return { xa, xb, xc, fa, fb, fc: f(xc) };
}

/** The vertex of the parabola through the three points, its denominator kept off zero. */
function parabolaVertex({ xa, xb, xc, fa, fb, fc }: Triple): number {
  const tmp1 = (xb - xa) * (fb - fc);
  const tmp2 = (xb - xc) * (fb - fa);
  const value = tmp2 - tmp1;
  const denominator = Math.abs(value) < VERY_SMALL ? 2 * VERY_SMALL : 2 * value;
  return xb - ((xb - xc) * tmp2 - (xb - xa) * tmp1) / denominator;
}

const goldenPast = (from: number, to: number): number => to + GOLD * (to - from);
const shifted = (triple: Triple, w: number, fw: number): Triple => ({ xa: triple.xb, xb: triple.xc, xc: w, fa: triple.fb, fb: triple.fc, fc: fw });

/** A vertex between xb and xc: a bracket found, or a golden step past xc. */
function stepBetween(triple: Triple, w: number, f: Objective): BracketStep {
  const fw = f(w);
  if (fw < triple.fc) return { triple: { ...triple, xa: triple.xb, xb: w, fa: triple.fb, fb: fw }, done: true };
  if (fw > triple.fb) return { triple: { ...triple, xc: w, fc: fw }, done: true };
  const golden = goldenPast(triple.xb, triple.xc);
  return { triple: shifted(triple, golden, f(golden)), done: false };
}

/** A vertex past xc but within the growth limit: taken, then a golden step past it when it is still downhill. */
function stepBeyond(triple: Triple, w: number, f: Objective): Triple {
  const fw = f(w);
  if (!(fw < triple.fc)) return shifted(triple, w, fw);
  const golden = goldenPast(triple.xc, w);
  return { xa: triple.xc, xb: w, xc: golden, fa: triple.fc, fb: fw, fc: f(golden) };
}

function bracketStep(triple: Triple, f: Objective): BracketStep {
  const w = parabolaVertex(triple);
  const limit = triple.xb + GROW_LIMIT * (triple.xc - triple.xb);
  if ((w - triple.xc) * (triple.xb - w) > 0) return stepBetween(triple, w, f);
  if ((w - limit) * (limit - triple.xc) >= 0) return { triple: shifted(triple, limit, f(limit)), done: false };
  if ((w - limit) * (triple.xc - w) > 0) return { triple: stepBeyond(triple, w, f), done: false };
  const golden = goldenPast(triple.xb, triple.xc);
  return { triple: shifted(triple, golden, f(golden)), done: false };
}

/** scipy's three conditions: the middle value lowest, the points in order, and all finite. */
function isBracket({ xa, xb, xc, fa, fb, fc }: Triple): boolean {
  const lowest = (fb < fc && fb <= fa) || (fb < fa && fb <= fc);
  const ordered = (xa < xb && xb < xc) || (xc < xb && xb < xa);
  return lowest && ordered && [xa, xb, xc].every(Number.isFinite);
}

/** Three points with the middle one lowest, grown downhill from (0, 1); null when there is none (f unbounded below, or flat). */
function bracketed(f: Objective): Triple | null {
  const state: BracketStep & { iterations: number } = { triple: bracketStart(f), done: false, iterations: 0 };
  while (!state.done && state.triple.fc < state.triple.fb) {
    if (state.iterations > BRACKET_ITERATIONS) return null;
    state.iterations += 1;
    Object.assign(state, bracketStep(state.triple, f));
  }
  return isBracket(state.triple) ? state.triple : null;
}

/** Brent's state: the best point x, the second best w, the previous w as v, the bracket [a, b], and the last two steps. */
interface BrentState {
  x: number;
  w: number;
  v: number;
  fx: number;
  fw: number;
  fv: number;
  a: number;
  b: number;
  deltax: number;
  rat: number;
}

interface Steps {
  deltax: number;
  rat: number;
}

function goldenStep(state: BrentState, middle: number): Steps {
  const deltax = state.x >= middle ? state.a - state.x : state.b - state.x;
  return { deltax, rat: GOLDEN_SECTION * deltax };
}

/** The parabolic step through x, w and v when it falls inside the bracket and shrinks, else a golden step. */
function parabolicStep(state: BrentState, tol1: number, middle: number): Steps {
  const { x, w, v, fx, fw, fv, a, b } = state;
  const tmp1 = (x - w) * (fx - fv);
  const tmp2 = (x - v) * (fx - fw);
  const twice = 2 * (tmp2 - tmp1);
  const p = (twice > 0 ? -1 : 1) * ((x - v) * tmp2 - (x - w) * tmp1);
  const q = Math.abs(twice);
  if (!(p > q * (a - x) && p < q * (b - x) && Math.abs(p) < Math.abs(HALF * q * state.deltax))) return goldenStep(state, middle);
  const u = x + p / q;
  const nearEnd = u - a < 2 * tol1 || b - u < 2 * tol1;
  return { deltax: state.rat, rat: nearEnd ? (middle - x >= 0 ? tol1 : -tol1) : p / q };
}

/** The state once f(u) is known: the bracket shrunk and the three best points updated. */
function afterSample(state: BrentState, u: number, fu: number): BrentState {
  if (fu <= state.fx) {
    const ends = u >= state.x ? { a: state.x } : { b: state.x };
    return { ...state, ...ends, v: state.w, fv: state.fw, w: state.x, fw: state.fx, x: u, fx: fu };
  }
  const ends = u < state.x ? { a: u } : { b: u };
  if (fu <= state.fw || state.w === state.x) return { ...state, ...ends, v: state.w, fv: state.fw, w: u, fw: fu };
  if (fu <= state.fv || state.v === state.x || state.v === state.w) return { ...state, ...ends, v: u, fv: fu };
  return { ...state, ...ends };
}

function brentStep(state: BrentState, f: Objective, tol1: number, middle: number): BrentState {
  const steps = Math.abs(state.deltax) <= tol1 ? goldenStep(state, middle) : parabolicStep(state, tol1, middle);
  const u = Math.abs(steps.rat) < tol1 ? state.x + (steps.rat >= 0 ? tol1 : -tol1) : state.x + steps.rat;
  return afterSample({ ...state, ...steps }, u, f(u));
}

const found = (x: number, value: number): Read<ScalarMinimum> => (Number.isFinite(x) && Number.isFinite(value) ? { x, value } : NUM_ERROR);

/** The minimum by Brent's method to within tolerance·|x| + 1e-11, as minimize_scalar(method="brent"); #NUM! without a bracket or within 500 iterations. */
export function brentMinimum(f: Objective, tolerance: number): Read<ScalarMinimum> {
  const triple = bracketed(f);
  if (!triple) return NUM_ERROR;
  const [a, b] = triple.xa < triple.xc ? [triple.xa, triple.xc] : [triple.xc, triple.xa];
  const state: { current: BrentState } = {
    current: { x: triple.xb, w: triple.xb, v: triple.xb, fx: triple.fb, fw: triple.fb, fv: triple.fb, a, b, deltax: 0, rat: 0 },
  };
  for (let iteration = 0; iteration < BRENT_ITERATIONS; iteration += 1) {
    const { x, a: low, b: high } = state.current;
    const tol1 = tolerance * Math.abs(x) + MIN_TOLERANCE;
    const middle = HALF * (low + high);
    if (Math.abs(x - middle) < 2 * tol1 - HALF * (high - low)) return found(x, state.current.fx);
    state.current = brentStep(state.current, f, tol1, middle);
  }
  return NUM_ERROR;
}

/** fminbound's state: the best point xf, the two before it (nfc, fulc), the interval [a, b], and the last two steps. */
interface BoundedState {
  a: number;
  b: number;
  xf: number;
  fx: number;
  nfc: number;
  fnfc: number;
  fulc: number;
  ffulc: number;
  e: number;
  rat: number;
}

const unitSign = (value: number): number => (value >= 0 ? 1 : -1);

function boundedGolden(state: BoundedState, middle: number): { e: number; rat: number } {
  const e = state.xf >= middle ? state.a - state.xf : state.b - state.xf;
  return { e, rat: GOLDEN_MEAN * e };
}

/** The parabolic step through the three best points when it is inside and shrinks, else a golden step. */
function boundedParabolic(state: BoundedState, tol1: number, middle: number): { e: number; rat: number } {
  const { xf, fx, nfc, fnfc, fulc, ffulc, a, b } = state;
  const r = (xf - nfc) * (fx - ffulc);
  const q0 = (xf - fulc) * (fx - fnfc);
  const twice = 2 * (q0 - r);
  const p = (twice > 0 ? -1 : 1) * ((xf - fulc) * q0 - (xf - nfc) * r);
  const q = Math.abs(twice);
  if (!(Math.abs(p) < Math.abs(HALF * q * state.e) && p > q * (a - xf) && p < q * (b - xf))) return boundedGolden(state, middle);
  const x = xf + p / q;
  const nearEnd = x - a < 2 * tol1 || b - x < 2 * tol1;
  return { e: state.rat, rat: nearEnd ? tol1 * unitSign(middle - xf) : p / q };
}

/** The state once f(x) is known, as fminbound updates it. */
function afterBoundedSample(state: BoundedState, x: number, fu: number): BoundedState {
  if (fu <= state.fx) {
    const ends = x >= state.xf ? { a: state.xf } : { b: state.xf };
    return { ...state, ...ends, fulc: state.nfc, ffulc: state.fnfc, nfc: state.xf, fnfc: state.fx, xf: x, fx: fu };
  }
  const ends = x < state.xf ? { a: x } : { b: x };
  if (fu <= state.fnfc || state.nfc === state.xf) return { ...state, ...ends, fulc: state.nfc, ffulc: state.fnfc, nfc: x, fnfc: fu };
  if (fu <= state.ffulc || state.fulc === state.xf || state.fulc === state.nfc) return { ...state, ...ends, fulc: x, ffulc: fu };
  return { ...state, ...ends };
}

function boundedStep(state: BoundedState, f: Objective, tol1: number, middle: number): BoundedState {
  const steps = Math.abs(state.e) > tol1 ? boundedParabolic(state, tol1, middle) : boundedGolden(state, middle);
  const x = state.xf + unitSign(steps.rat) * Math.max(Math.abs(steps.rat), tol1);
  return afterBoundedSample({ ...state, ...steps }, x, f(x));
}

const boundedTolerance = (xf: number, xatol: number): number => SQRT_EPSILON * Math.abs(xf) + xatol / THIRD;

/** The minimum in [lower, upper] to within xatol, as minimize_scalar(method="bounded"); #NUM! after 500 evaluations. */
export function boundedMinimum(f: Objective, lower: number, upper: number, xatol: number): Read<ScalarMinimum> {
  const start = lower + GOLDEN_MEAN * (upper - lower);
  const fx = f(start);
  const state = { current: { a: lower, b: upper, xf: start, fx, nfc: start, fnfc: fx, fulc: start, ffulc: fx, e: 0, rat: 0 }, evaluations: 1 };
  const middle = (): number => HALF * (state.current.a + state.current.b);
  const unsettled = (): boolean =>
    Math.abs(state.current.xf - middle()) > 2 * boundedTolerance(state.current.xf, xatol) - HALF * (state.current.b - state.current.a);
  while (unsettled()) {
    state.current = boundedStep(state.current, f, boundedTolerance(state.current.xf, xatol), middle());
    state.evaluations += 1;
    if (state.evaluations >= BOUNDED_EVALUATIONS) return NUM_ERROR;
  }
  return found(state.current.xf, state.current.fx);
}
