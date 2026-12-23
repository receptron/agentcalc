/**
 * Solving a power equation for the one value left out of effect size, group 1's n and power, as
 * statsmodels' solve_power does: the power directly, n searched from 2 per group up, the effect size
 * from 0 outward on the alternative's side. Each search doubles to a bracket and bisects it to the
 * last bit, where statsmodels stops its root finder at an x tolerance of 1e-5. Pure.
 */

import { NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { MISS_FROM, SMALLEST_NOBS, type PowerOf, type TestDesign } from "./power-analysis-math";

/** Effect size, group 1's n and power, each a number or null when left out to be solved. */
export interface PowerQuestion {
  effect: number | null;
  nobs: number | null;
  power: number | null;
}

// Doublings past the start before a search gives up: 2^1100 is past the largest number.
const MAX_DOUBLINGS = 1100;
// Enough halvings to bring any bracket of doubles down to two neighbours.
const MAX_HALVINGS = 2200;

interface Bracket {
  low: number;
  high: number;
}

/** Where a doubling met NaN at `high` (a power past what can be summed) above a finite `low` below target: halves between them for a point that reaches target; null when the target lies past the last finite point. */
function bracketBeforeNaN(f: (x: number) => number, target: number, bracket: Bracket): Bracket | null {
  const state = { ...bracket };
  for (let step = 0; step < MAX_HALVINGS; step += 1) {
    const middle = state.low + (state.high - state.low) / 2;
    if (middle <= state.low || middle >= state.high) return null;
    const value = f(middle);
    if (Number.isNaN(value)) state.high = middle;
    else if (value < target) state.low = middle;
    else return { low: state.low, high: middle };
  }
  return null;
}

/** [low, high] with f(low) < target ≤ f(high), f rising, found by doubling high; null when none is. */
function bracketFrom(f: (x: number) => number, target: number, low: number): Bracket | null {
  const state = { low, high: Math.min(Math.max(2 * low, 1), Number.MAX_VALUE), doublings: 0 };
  while (f(state.high) < target) {
    if (state.doublings >= MAX_DOUBLINGS || state.high === Number.MAX_VALUE) return null;
    state.low = state.high;
    state.high = Math.min(2 * state.high, Number.MAX_VALUE);
    state.doublings += 1;
  }
  return Number.isNaN(f(state.high)) ? bracketBeforeNaN(f, target, state) : state;
}

/** The x in the bracket where f reaches target, to neighbouring doubles: the nearer of the two; #NUM! when f has no value inside it, so the bracket cannot be resolved. */
function bisected(f: (x: number) => number, target: number, bracket: Bracket): number | SpreadsheetError {
  const state = { ...bracket };
  for (let step = 0; step < MAX_HALVINGS; step += 1) {
    const middle = state.low + (state.high - state.low) / 2;
    if (middle <= state.low || middle >= state.high) break;
    const value = f(middle);
    if (Number.isNaN(value)) return NUM_ERROR;
    if (value < target) state.low = middle;
    else state.high = middle;
  }
  return f(state.high) - target <= target - f(state.low) ? state.high : state.low;
}

/** The x ≥ low where a rising f reaches target: #NUM! when f(low) already does or never does. */
function risingRoot(f: (x: number) => number, target: number, low: number): number | SpreadsheetError {
  if (!(f(low) < target)) return NUM_ERROR;
  const bracket = bracketFrom(f, target, low);
  return bracket ? bisected(f, target, bracket) : NUM_ERROR;
}

/** The side an effect must lie on for the alternative: −1 for "smaller", else +1. */
const effectSide = ({ alternative }: TestDesign): number => (alternative === "smaller" ? -1 : 1);

/** How the POWER functions search: n from `smallestNobs` up, and where `missOf` is given (1 − power summed directly), on it for a power of one half and up, where the power itself has lost its last digits. */
export interface SolveOptions {
  readonly smallestNobs: number;
  readonly missOf?: PowerOf;
}

interface Search {
  rising: (x: number) => number;
  target: number;
}

/** The rising function of x and the target a search for `power` follows, given the power and, maybe, 1 − power at an effect and n. */
function searchFor(power: number, at: (x: number) => [number, number], options: SolveOptions, design: TestDesign, powerOf: PowerOf): Search {
  const { missOf } = options;
  if (missOf === undefined || power < MISS_FROM) return { rising: (x) => powerOf(...at(x), design), target: power };
  return { rising: (x) => -missOf(...at(x), design), target: -(1 - power) };
}

/** The x ≥ low where the power at `at(x)` reaches `power`: #NUM! when the power reported at low already does, whichever form the search then follows. */
function powerRoot(power: number, at: (x: number) => [number, number], low: number, solving: Solving): number | SpreadsheetError {
  if (!(solving.powerOf(...at(low), solving.design) < power)) return NUM_ERROR;
  const search = searchFor(power, at, solving.options, solving.design, solving.powerOf);
  return risingRoot(search.rising, search.target, low);
}

/** What every search shares: the design, the power function and the options. */
interface Solving {
  readonly design: TestDesign;
  readonly powerOf: PowerOf;
  readonly options: SolveOptions;
}

/** n for a power: #NUM! for no effect, an effect on the wrong side of a one-sided test, or a power the smallest n already has. */
function solvedNobs(effect: number, power: number, solving: Solving): number | SpreadsheetError {
  const wrongSide = solving.design.alternative !== "two-sided" && effect * effectSide(solving.design) <= 0;
  if (effect === 0 || wrongSide) return NUM_ERROR;
  return powerRoot(power, (nobs) => [effect, nobs], solving.options.smallestNobs, solving);
}

/** The effect size for a power at n, on the alternative's side (positive when two-sided). */
function solvedEffect(nobs: number, power: number, solving: Solving): number | SpreadsheetError {
  const side = effectSide(solving.design);
  const root = powerRoot(power, (size) => [side * size, nobs], 0, solving);
  return typeof root === "number" ? side * root : root;
}

const isProbability = (value: number): boolean => value > 0 && value < 1;

/** Why a question has no answer before solving: not exactly one value left out (#VALUE!), or a level, power or ratio out of range (#NUM!). */
function questionProblem(question: PowerQuestion, design: TestDesign): SpreadsheetError | null {
  const leftOut = [question.effect, question.nobs, question.power].filter((value) => value === null).length;
  if (leftOut !== 1) return VALUE_ERROR;
  const powerInRange = question.power === null || isProbability(question.power);
  return isProbability(design.alpha) && design.ratio > 0 && powerInRange && (question.nobs ?? 1) > 0 ? null : NUM_ERROR;
}

/** The value left out, the question already checked. */
function answerTo({ effect, nobs, power }: PowerQuestion, design: TestDesign, powerOf: PowerOf, options: SolveOptions): number | SpreadsheetError {
  if (power === null) return powerOf(effect ?? 0, nobs ?? 0, design);
  if (nobs === null) return solvedNobs(effect ?? 0, power, { design, powerOf, options });
  return solvedEffect(nobs, power, { design, powerOf, options });
}

/** The POWER functions: the value left out; #NUM! where the power cannot be had or reached. */
export function solvePower(
  question: PowerQuestion,
  design: TestDesign,
  powerOf: PowerOf,
  options: SolveOptions = { smallestNobs: SMALLEST_NOBS },
): number | SpreadsheetError {
  const answer = questionProblem(question, design) ?? answerTo(question, design, powerOf, options);
  return typeof answer === "number" && !Number.isFinite(answer) ? NUM_ERROR : answer;
}
