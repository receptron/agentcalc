/**
 * The first or second derivative of a function that may fail, by Richardson extrapolation of central
 * differences in Ridders' form: the difference at a shrinking step, extrapolated to step 0 in a
 * tableau, keeping the entry whose estimated error is smallest. Pure: a sampled function in, the
 * derivative and its error estimate (or the failure) out.
 */

import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { unmetered, type WorkMeter } from "../workMeter";
import type { Quadrature, Sample } from "./lambda-quadrature-math";
import type { Read } from "./table-args";

export type DerivativeOrder = 1 | 2;

// scipy's initial step.
const INITIAL_STEP = 0.5;
// Ridders' step ratio, the tableau's rungs, and the growth of the error that ends it.
const STEP_RATIO = 1.4;
const RUNGS = 20;
const GROWTH_LIMIT = 2;
// How often the first step is shrunk to bring x ± step inside the function's domain, and how much
// further it is cut once inside, so the differences do not reach to the domain's edge.
const DOMAIN_SHRINKS = 40;
const DOMAIN_MARGIN = 10;
// A tableau whose best error (relative to the derivative past 1) is above SETTLED starts again from a step
// RESTART_FACTOR times smaller, as a function varying faster than the first step outruns its extrapolation;
// one still above UNSETTLED after the restarts is no answer.
const SETTLED = 1e-10;
const RESTART_FACTOR = 100;
const RESTARTS = 3;
const UNSETTLED = 1e-6;

/** The central difference of the given order at step h, with the rounding its values carry into it. */
type Difference = (h: number) => Read<Quadrature>;

/** The difference at step h and its rounding: ε times the size of the values it combines, over its divisor. */
function differenceOf(order: DerivativeOrder, above: number, centre: number, below: number, h: number): Quadrature {
  const divisor = order === 1 ? 2 * h : h * h;
  const combined = order === 1 ? above - below : above - 2 * centre + below;
  const size = Math.abs(above) + Math.abs(below) + (order === 1 ? 0 : 2 * Math.abs(centre));
  return { value: combined / divisor, error: (Number.EPSILON * size) / divisor };
}

function centralDifference(f: Sample, x: number, order: DerivativeOrder, meter: WorkMeter): Difference {
  const at = (point: number): Read<number> => {
    meter(1);
    return f(point);
  };
  const centre = order === 2 ? at(x) : 0;
  return (h) => {
    const [above, below] = [at(x + h), at(x - h)];
    if (isSpreadsheetErrorValue(centre)) return centre;
    if (isSpreadsheetErrorValue(above)) return above;
    if (isSpreadsheetErrorValue(below)) return below;
    return differenceOf(order, above, centre, below, h);
  };
}

interface Rung extends Quadrature {
  step: number;
}

function rungAt(difference: Difference, step: number): Read<Rung> {
  const found = difference(step);
  return isSpreadsheetErrorValue(found) ? found : { ...found, step };
}

/** The first step at which the difference answers, shrinking from the initial one (and then cut by the
 *  margin when it had to shrink); the last error when none answers. */
function firstRung(difference: Difference, step: number, shrinksLeft: number, shrunk = false): Read<Rung> {
  const rung = rungAt(difference, step);
  if (!isSpreadsheetErrorValue(rung)) return shrunk ? rungAt(difference, step / DOMAIN_MARGIN) : rung;
  return shrinksLeft === 0 ? rung : firstRung(difference, step / STEP_RATIO, shrinksLeft - 1, true);
}

interface Tableau {
  column: number[];
  best: Quadrature;
  step: number;
}

/** The tableau's next column from the difference at the next step, and the best entry so far; an entry's
 *  error is never taken below the newest difference's rounding. */
function nextColumn(tableau: Tableau, { value: newest, error: rounding }: Quadrature): { column: number[]; best: Quadrature } {
  const factor = STEP_RATIO * STEP_RATIO;
  return tableau.column.reduce(
    (built, previous, j) => {
      const lower = built.column[j] ?? newest;
      const power = factor ** (j + 1);
      const value = (lower * power - previous) / (power - 1);
      const error = Math.max(Math.abs(value - lower), Math.abs(value - previous), rounding);
      return { column: [...built.column, value], best: error <= built.best.error ? { value, error } : built.best };
    },
    { column: [newest], best: tableau.best },
  );
}

function extrapolated(difference: Difference, tableau: Tableau, rungsLeft: number): Read<Quadrature> {
  if (rungsLeft === 0) return tableau.best;
  const step = tableau.step / STEP_RATIO;
  const newest = difference(step);
  if (isSpreadsheetErrorValue(newest)) return newest;
  const { column, best } = nextColumn(tableau, newest);
  const [diagonal = 0, previousDiagonal = 0] = [column.at(-1), tableau.column.at(-1)];
  // Once the extrapolations drift apart by more than twice the best error, rounding has taken over.
  if (Math.abs(diagonal - previousDiagonal) >= GROWTH_LIMIT * best.error) return best;
  return extrapolated(difference, { column, best, step }, rungsLeft - 1);
}

const relativeError = ({ value, error }: Quadrature): number => error / Math.max(1, Math.abs(value));

/** The tableau from one first step. */
function tableauFrom(difference: Difference, step: number): Read<Quadrature> {
  const rung = rungAt(difference, step);
  if (isSpreadsheetErrorValue(rung)) return rung;
  const start: Tableau = { column: [rung.value], best: { value: rung.value, error: Number.MAX_VALUE }, step: rung.step };
  return extrapolated(difference, start, RUNGS - 1);
}

/** The best of the tableaux from `step` and, while none has settled, from steps RESTART_FACTOR times smaller. */
function bestTableau(difference: Difference, step: number, restartsLeft: number, best?: Quadrature): Read<Quadrature> {
  const found = tableauFrom(difference, step);
  if (isSpreadsheetErrorValue(found)) return best ?? found;
  const better = best && relativeError(best) <= relativeError(found) ? best : found;
  if (relativeError(better) <= SETTLED || restartsLeft === 0) return better;
  return bestTableau(difference, step / RESTART_FACTOR, restartsLeft - 1, better);
}

/** The derivative of the given order at x with its error estimate; the function's error where it answers none
 *  near x, and #NUM! where no tableau settles. */
export function derivativeAt(f: Sample, x: number, order: DerivativeOrder, meter: WorkMeter = unmetered): Read<Quadrature> {
  const difference = centralDifference(f, x, order, meter);
  const first = firstRung(difference, INITIAL_STEP, DOMAIN_SHRINKS);
  if (isSpreadsheetErrorValue(first)) return first;
  const best = bestTableau(difference, first.step, RESTARTS);
  return isSpreadsheetErrorValue(best) || relativeError(best) <= UNSETTLED ? best : NUM_ERROR;
}
