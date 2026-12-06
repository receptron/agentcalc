/**
 * The root searches behind IRR and XIRR. Excel's own search picks which root a series answers (and
 * whether it answers one); Excel stops it within 1e-7 or 1e-8, so the root it settles near is then
 * carried by Newton steps to the double nearest it. Pure: a residual function in, a rate or null out.
 */

/** A series' value at a rate and its slope there, or null where it cannot be evaluated. */
export type Series = (rate: number) => { value: number; slope: number } | null;

/** A residual at a point, or null where it cannot be evaluated. */
export type Residual = (point: number) => number | null;

const SECANT_OFFSET = 0.001;
const SECANT_TOLERANCE = 1e-7;
const SECANT_LAST_TOLERANCE = 1e-4;
const SECANT_STEPS = 200;
const TINY = 2 ** -1026;

const NEWTON_STEPS = 100;
const NEWTON_TOLERANCE = 1e-7;
const POLISH_STEPS = 100;
const ROOT_RESIDUAL = 1e-8;

const isNormal = (x: number): boolean => Number.isFinite(x) && !(Math.abs(x) < TINY);
const isNegative = (x: number): boolean => x < 0 && !(Math.abs(x) < TINY);
const exceeds = (quantity: number, tolerance: number): boolean => {
  const excess = Math.abs(quantity) - tolerance;
  return isNormal(excess) && excess > 0;
};

interface SecantPair {
  older: number;
  olderValue: number;
  newer: number;
  newerValue: number;
}

/** The pair with its older point moved 0.001 away when the two residuals do not differ. */
function nudgedOlder(residual: Residual, pair: SecantPair): SecantPair | null {
  if (isNormal(pair.newerValue - pair.olderValue)) return pair;
  const gap = pair.older - pair.newer;
  const older = !isNormal(gap) || isNegative(gap) ? pair.older + SECANT_OFFSET : pair.older - SECANT_OFFSET;
  const olderValue = residual(older);
  if (olderValue === null || !isNormal(pair.newerValue - olderValue)) return null;
  return { ...pair, older, olderValue };
}

/** One secant step: the point where the line through the pair crosses zero replaces the older one. */
function secantStep(residual: Residual, pair: SecantPair): SecantPair | null {
  const nudged = nudgedOlder(residual, pair);
  if (nudged === null) return null;
  const { older, olderValue, newer, newerValue } = nudged;
  const next = newer - ((newer - older) * newerValue) / (newerValue - olderValue);
  const nextValue = residual(next);
  return nextValue === null ? null : { older: newer, olderValue: newerValue, newer: next, newerValue: nextValue };
}

const settled = (pair: SecantPair, tolerance: number): boolean => !exceeds(pair.newerValue, tolerance) && !exceeds(pair.newer - pair.older, tolerance);

/** The point a secant search settles on, with the tolerance it met. */
export interface SecantRoot {
  point: number;
  tolerance: number;
}

function secantFrom(residual: Residual, pair: SecantPair, stepsLeft: number): SecantRoot | null {
  if (stepsLeft === 0) return settled(pair, SECANT_LAST_TOLERANCE) ? { point: pair.newer, tolerance: SECANT_LAST_TOLERANCE } : null;
  const next = secantStep(residual, pair);
  if (next === null) return null;
  return settled(next, SECANT_TOLERANCE) ? { point: next.newer, tolerance: SECANT_TOLERANCE } : secantFrom(residual, next, stepsLeft - 1);
}

/** Excel's alternating secant search from `start`: the second point 0.001 away, settled when the
 *  residual and the step are within 1e-7, or after 100 passes within 1e-4; null when it fails. */
export function secantSearch(residual: Residual, start: number): SecantRoot | null {
  const startValue = residual(start);
  if (startValue === null) return null;
  const second = isNegative(startValue) ? start - SECANT_OFFSET : start + SECANT_OFFSET;
  const secondValue = residual(second);
  if (secondValue === null) return null;
  return secantFrom(residual, { older: start, olderValue: startValue, newer: second, newerValue: secondValue }, SECANT_STEPS);
}

/** Newton's method from `guess`, settled when the value or the step is within 1e-7; null when a
 *  step or the series is not finite, or it does not settle. A step may pass below -1 on its way. */
export function newtonRoot(series: Series, guess: number, stepsLeft = NEWTON_STEPS): number | null {
  const at = series(guess);
  if (at === null || stepsLeft === 0) return null;
  if (Math.abs(at.value) < NEWTON_TOLERANCE) return guess;
  const next = guess - at.value / at.slope;
  if (!Number.isFinite(next)) return null;
  return Math.abs(next - guess) < NEWTON_TOLERANCE ? next : newtonRoot(series, next, stepsLeft - 1);
}

const magnitude = (series: Series, rate: number): number => Math.abs(series(rate)?.value ?? Number.NaN);

/** `start` carried by Newton steps while each lowers the series' magnitude. */
export function polishedRoot(series: Series, start: number, stepsLeft = POLISH_STEPS): number {
  const at = series(start);
  if (at === null || at.value === 0 || stepsLeft === 0) return start;
  const next = start - at.value / at.slope;
  if (!(next > -1) || !(magnitude(series, next) < Math.abs(at.value))) return start;
  return polishedRoot(series, next, stepsLeft - 1);
}

/** The series evaluated only above -1, so that Newton's method stops where a step leaves those rates. */
export const aboveMinusOne =
  (series: Series): Series =>
  (rate) =>
    rate > -1 ? series(rate) : null;

/** The magnitudes of the terms a series adds up at a rate. */
export type TermSizes = (rate: number) => number[];

/** Whether `rate` is a root: above -1, every term finite (an overflowing term leaves the series'
 *  value meaningless), and the series within 1e-8 of the terms' total. Both sides are divided by the
 *  largest term so that terms near the largest double compare without the total overflowing. */
export function isRoot(series: Series, termSizes: TermSizes, rate: number): boolean {
  const sizes = termSizes(rate);
  const largest = Math.max(0, ...sizes);
  const scaledTotal = sizes.reduce((total, size) => total + size / largest, 0);
  return rate > -1 && Number.isFinite(largest) && magnitude(series, rate) / largest <= ROOT_RESIDUAL * scaledTotal;
}

/** The first of the candidate starts that, polished, is a root; null when none is. */
export function firstRoot(series: Series, termSizes: TermSizes, candidates: (() => number | null)[]): number | null {
  return candidates.reduce<number | null>((found, candidate) => {
    if (found !== null) return found;
    const start = candidate();
    if (start === null) return null;
    const root = polishedRoot(series, start);
    return isRoot(series, termSizes, root) ? root : null;
  }, null);
}

const BISECTION_PASSES = 100;
const BISECTION_TOLERANCE = 1e-8;

/** A dated series as Excel's XIRR search sees it: the first value, and the later values discounted
 *  at a rate (null where that cannot be evaluated). */
export interface DatedResidual {
  first: number;
  later: Residual;
}

interface Bisection {
  rate: number;
  later: number;
  low: number;
  high: number;
}

/** Whether `value` lies on the other side of zero from the first value. */
const opposite = (first: number, value: number): boolean => first !== 0 && Math.sign(value) === -Math.sign(first);

const narrow = (low: number, high: number): boolean => Math.abs(high - low) < (Math.abs(low + high) + 1) * BISECTION_TOLERANCE;

/** The state after moving to `rate`, or null when the later values cannot be evaluated there. */
function movedTo(dated: DatedResidual, state: Bisection, rate: number): Bisection | null {
  const later = dated.later(rate);
  return later === null ? null : { ...state, rate, later };
}

/** A negative guess: bisect from 0 toward -1 until both the residual and the bracket are small. */
function bisectBelowZero(dated: DatedResidual, state: Bisection, passesLeft: number): number | null {
  if (passesLeft === 0) return null;
  const residual = dated.first + state.later;
  const residualLimit = (Math.abs(state.later) + Math.abs(dated.first)) * BISECTION_TOLERANCE;
  if (Math.abs(residual) < residualLimit && narrow(state.low, state.high)) return state.rate;
  const bracket = opposite(dated.first, residual) ? { low: state.low, high: state.rate } : { low: state.rate, high: state.high };
  const next = movedTo(dated, { ...state, ...bracket }, (bracket.high - bracket.low) / 2 + bracket.low);
  return next === null ? null : bisectBelowZero(dated, next, passesLeft - 1);
}

/** The rate a positive guess moves to before a bracket is found: doubled while the residual is
 *  still opposite to the first value, else halved with the bracket [0, rate]. */
function widened(dated: DatedResidual, state: Bisection): { rate: number; bracketed: boolean; low: number; high: number } {
  if (opposite(dated.first, dated.first + state.later)) return { rate: state.rate * 2, bracketed: false, low: state.low, high: state.high };
  return { rate: state.rate / 2, bracketed: true, low: 0, high: state.rate };
}

/** The rate and bracket after one bisection pass inside a bracket. */
function bisected(dated: DatedResidual, state: Bisection): { low: number; high: number; rate: number } {
  const bracket = opposite(dated.first, dated.first + state.later) ? { low: state.rate, high: state.high } : { low: state.low, high: state.rate };
  return { ...bracket, rate: (bracket.high - bracket.low) / 2 + bracket.low };
}

/** A positive guess: double until the residual changes side, then bisect; settled on the bracket alone. */
function bisectAboveZero(dated: DatedResidual, state: Bisection & { bracketed: boolean }, passesLeft: number): number | null {
  if (passesLeft === 0) return null;
  if (state.bracketed && narrow(state.low, state.high)) return state.rate;
  const step = state.bracketed ? { ...bisected(dated, state), bracketed: true } : widened(dated, state);
  const next = movedTo(dated, { ...state, ...step }, step.rate);
  return next === null ? null : bisectAboveZero(dated, { ...next, bracketed: step.bracketed }, passesLeft - 1);
}

/** Excel's XIRR search from `guess` (non-zero, above -1): the guess is negated when the first value
 *  outweighs the sum of the rest and it is positive; null when it does not settle in 100 passes. */
export function datedBisection(dated: DatedResidual, laterSum: number, guess: number): number | null {
  const rate = Math.abs(dated.first) > Math.abs(laterSum) && guess > 0 ? -guess : guess;
  const start = movedTo(dated, { rate, later: 0, low: 0, high: rate < 0 ? -1 : 0 }, rate);
  if (start === null) return null;
  return rate < 0 ? bisectBelowZero(dated, start, BISECTION_PASSES) : bisectAboveZero(dated, { ...start, bracketed: false }, BISECTION_PASSES);
}
