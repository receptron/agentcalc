// Tolerances and helpers the MINIMIZE-with-constraints tests share.

import assert from "node:assert/strict";
import { field, isNumbers } from "./fixtureGuards.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import type { LinearRows } from "../../src/engine/functions/linear-program-math.ts";

// Where x must land beside scipy's tight run, relative to max(1, |x|): scipy's own x is only this close (its ftol is
// on f, and f is flat at a minimum).
export const LOCATION_TOLERANCE = 1e-4;
// A derivative by differences agrees with the exact one to this share of max(1, |value|).
export const DIFFERENCE_TOLERANCE = 1e-8;
export const scale = (value: number): number => Math.max(1, Math.abs(value));
export const spilled = (formula: string): unknown[] => spilledBeside(formula, [[""]]).flat();
export const NO_ROWS: LinearRows = { coefficients: [], rhs: [] };
// How much further than scipy's default run the engine's f may sit from the tight run, relative to max(1, |f|): rounding only.
export const OBJECTIVE_SLACK = 1e-9;

/** scipy's SLSQP answer at a tight tolerance (best) and at its default one. */
export interface ScipyRuns {
  x_best: number[];
  fun_best: number;
  x_default: number[];
  fun_default: number;
}

/** Whether a fixture case holds a feasible problem's two scipy runs. */
export const hasScipyRuns = (value: object): boolean =>
  field(value, "infeasible") === false &&
  isNumbers(field(value, "x_best")) &&
  typeof field(value, "fun_best") === "number" &&
  isNumbers(field(value, "x_default")) &&
  typeof field(value, "fun_default") === "number";

/** Whether `found` sits at scipy's default answer or nearer the tight one: no further from `best` than `scipyDefault`
 *  is, plus `slack`. */
const asNearAsScipy = (found: number, best: number, scipyDefault: number, slack: number): boolean =>
  Math.abs(found - best) <= Math.abs(scipyDefault - best) + slack * scale(best);

/** The answer's x and f(x), each as near scipy's tight run as its default run is. */
export function expectAsNearAsScipy(reference: ScipyRuns, answer: unknown[]): void {
  assert.ok(isNumbers(answer), String(answer));
  const size = reference.x_best.length;
  const [x, value] = [answer.slice(0, size), answer[size] ?? Number.NaN];
  const context = `x ${String(x)}, f ${value} against scipy's default ${String(reference.x_default)}, ${reference.fun_default}`;
  assert.ok(asNearAsScipy(value, reference.fun_best, reference.fun_default, OBJECTIVE_SLACK), context);
  x.forEach((entry, at) => {
    assert.ok(asNearAsScipy(entry, reference.x_best[at] ?? Number.NaN, reference.x_default[at] ?? Number.NaN, LOCATION_TOLERANCE), context);
  });
}

/** The formula's x and f(x) within `tolerance` (relative past 1) of the expected ones. */
export function assertLandsOn(formula: string, expectedX: number[], expectedValue: number, tolerance = LOCATION_TOLERANCE): void {
  const answer = spilled(formula);
  assert.ok(isNumbers(answer), `${formula}: ${String(answer)}`);
  expectedX.forEach((expected, at) =>
    assert.ok(Math.abs((answer[at] ?? Number.NaN) - expected) <= tolerance * scale(expected), `${formula}: ${String(answer)}`),
  );
  assert.ok(Math.abs((answer[expectedX.length] ?? Number.NaN) - expectedValue) <= tolerance * scale(expectedValue), `${formula}: ${String(answer)}`);
}
