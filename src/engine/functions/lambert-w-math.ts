/**
 * LAMBERTW's numerics: the real branches 0 and −1 of W, the inverse of w·eʷ (scipy.special.lambertw's
 * real part where it is real). Near the branch point −1/e by its series in p = √(2(e·x + 1)); elsewhere
 * from a first guess by Halley's iteration, or by Newton's on w + ln|w| = ln|x| where w·eʷ would
 * overflow or underflow. Pure.
 */

// The double nearest −1/e: W is −1 there on both branches, and not real below it.
export const BRANCH_POINT = -1 / Math.E;
// e − Math.E, so e·x + 1 keeps its digits where x is near −1/e.
const E_TAIL = 1.4456468917292502e-16;
// Corless et al.'s series of W about the branch point, in powers of p from p¹.
const BRANCH_SERIES = [1, -1 / 3, 11 / 72, -43 / 540, 769 / 17280, -221 / 8505, 680863 / 43545600, -1963 / 204120, 226287557 / 37623398400];
// The series alone serves while p is below this: its first left-out term is then a few units in the last
// place, where Halley's iteration loses about 1e-16/p to w·eʷ − x cancelling near the branch point.
const SERIES_ALONE_BELOW = 0.05;
// Past these, Newton's iteration on the logs replaces Halley's on w·eʷ.
const LARGE_X = 100;
const SMALL_NEGATIVE_X = -1e-2;
const MAX_STEPS = 50;
const TOLERANCE = 1e-16;
const SPLIT = 134217729;

/** a·b as an exact sum of two doubles (Dekker), so e·x + 1 does not lose the product's rounding. */
function exactProduct(a: number, b: number): [number, number] {
  const product = a * b;
  const [aHigh, bHigh] = [a * SPLIT - (a * SPLIT - a), b * SPLIT - (b * SPLIT - b)];
  const [aLow, bLow] = [a - aHigh, b - bHigh];
  return [product, aHigh * bHigh - product + aHigh * bLow + aLow * bHigh + aLow * bLow];
}

/** p = ±√(2(e·x + 1)), + for branch 0 and − for branch −1. */
function branchDistance(x: number, branch: number): number {
  const [high, low] = exactProduct(Math.E, x);
  const shifted = Math.max(high + 1 + (low + E_TAIL * x), 0);
  return (branch === 0 ? 1 : -1) * Math.sqrt(2 * shifted);
}

/** W by its series about the branch point. */
const branchSeries = (p: number): number => -1 + BRANCH_SERIES.reduceRight((sum, coefficient) => (sum + coefficient) * p, 0);

/** Halley's iteration on w·eʷ − x from a first guess. */
function halley(x: number, guess: number): number {
  const state = { w: guess };
  for (let step = 0; step < MAX_STEPS; step += 1) {
    const ew = Math.exp(state.w);
    const f = state.w * ew - x;
    const next = state.w - f / (ew * (state.w + 1) - ((state.w + 2) * f) / (2 * state.w + 2));
    const settled = Math.abs(next - state.w) <= TOLERANCE * Math.abs(next);
    state.w = next;
    if (settled || !Number.isFinite(next)) break;
  }
  return state.w;
}

/** Newton's iteration on w + ln|w| − ln|x| (the same equation in logs) from a first guess. */
function newtonOnLogs(x: number, guess: number): number {
  const [state, target] = [{ w: guess }, Math.log(Math.abs(x))];
  for (let step = 0; step < MAX_STEPS; step += 1) {
    const next = state.w - (state.w + Math.log(Math.abs(state.w)) - target) / (1 + 1 / state.w);
    const settled = Math.abs(next - state.w) <= TOLERANCE * Math.abs(next);
    state.w = next;
    if (settled) break;
  }
  return state.w;
}

/** ln|x| − ln|ln|x|| + ln|ln|x||/ln|x|: W's asymptotic start, far from the branch point. */
function asymptoticGuess(x: number): number {
  const first = Math.log(Math.abs(x));
  const second = Math.log(Math.abs(first));
  return first - second + second / first;
}

/** W₀(x) for x above the branch point. */
function principal(x: number): number {
  if (x === 0) return 0;
  const p = branchDistance(x, 0);
  if (p < SERIES_ALONE_BELOW) return branchSeries(p);
  if (x > LARGE_X) return newtonOnLogs(x, asymptoticGuess(x));
  return halley(x, x < 1 ? branchSeries(p) : Math.log1p(x));
}

/** W₋₁(x) for x between the branch point and 0. */
function lowerBranch(x: number): number {
  const p = branchDistance(x, -1);
  if (-p < SERIES_ALONE_BELOW) return branchSeries(p);
  if (x > SMALL_NEGATIVE_X) return newtonOnLogs(x, asymptoticGuess(x));
  return halley(x, branchSeries(p));
}

/** LAMBERTW: W on branch 0 (x ≥ −1/e) or −1 (−1/e ≤ x < 0); NaN where that branch is not real. */
export function lambertW(x: number, branch: number): number {
  if (branch !== 0 && branch !== -1) return Number.NaN;
  if (x === BRANCH_POINT) return -1;
  if (!(x > BRANCH_POINT) || !Number.isFinite(x)) return Number.NaN;
  if (branch === 0) return principal(x);
  if (branch === -1 && x < 0) return lowerBranch(x);
  return Number.NaN;
}
