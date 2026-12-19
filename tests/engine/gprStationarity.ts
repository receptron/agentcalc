// What a GPR fit promises about where it stops: the projected analytic gradient within gtol, or no step along any
// one log hyperparameter, from 1 down by halves to 2⁻²⁰, that raises the likelihood by more than both points' rounding,
// both taken with the rational quadratic in its log1p form.

import { covarianceGradients } from "../../src/engine/functions/gp-kernel-gradient-math.ts";
import type { Adjustable, KernelSettings } from "../../src/engine/functions/gp-kernel-math.ts";
import { gpFit, likelihoodGradient } from "../../src/engine/functions/gp-regression-math.ts";
import { isTrustworthyGain, measuredLikelihood } from "../../src/engine/functions/likelihood-rounding-math.ts";
import type { Matrix } from "../../src/engine/functions/matrix-math.ts";
import { isStationary } from "../../src/engine/functions/projected-bfgs-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

/** A table and the hyperparameters a fit reached on it, the free ones named. */
export interface FittedTable {
  points: Matrix;
  values: number[];
  settings: KernelSettings;
  free: readonly Adjustable[];
}

// scikit-learn's bounds, in the logs the search runs on.
const LOG_LOWER = Math.log(1e-5);
const LOG_UPPER = Math.log(1e5);
// The steps tried, in log space: 1, then halved down to 2⁻²⁰.
const LARGEST_STEP = 1;
const SHRINK = 0.5;
const SMALLEST_STEP = 2 ** -20;

const measured = (table: FittedTable, settings: KernelSettings) => measuredLikelihood(settings, table.points, table.values);

/** Whether −log likelihood's analytic gradient in the log1p form, projected onto the box, is within gtol at the
 *  fitted settings. */
export function hasStationaryGradient(table: FittedTable): boolean {
  const fit = gpFit(table.settings, table.points, table.values, "log1p form");
  if (isSpreadsheetErrorValue(fit)) return false;
  const gradient = likelihoodGradient(fit, covarianceGradients(table.settings, table.points, table.free, "log1p form")).map((slope) => -slope);
  const x = table.free.map((name) => Math.log(table.settings[name]));
  return isStationary({ x, gradient }, { lower: table.free.map(() => LOG_LOWER), upper: table.free.map(() => LOG_UPPER) });
}

/** The step sizes, from the largest down by halves to the smallest. */
const stepSizes = (size: number = LARGEST_STEP): number[] => (size < SMALLEST_STEP ? [] : [size, ...stepSizes(size * SHRINK)]);

/** A step of one free log hyperparameter, clamped into the bounds, that raises the likelihood past both points'
 *  rounding; null where none does. */
export function risingStep(table: FittedTable): string | null {
  const reached = measured(table, table.settings);
  const steps = table.free.flatMap((name) => stepSizes().flatMap((size) => [-size, size].map((step) => ({ name, step }))));
  const rising = steps.find(({ name, step }) => {
    const moved = Math.exp(Math.min(Math.max(Math.log(table.settings[name]) + step, LOG_LOWER), LOG_UPPER));
    return moved !== table.settings[name] && isTrustworthyGain(measured(table, { ...table.settings, [name]: moved }), reached);
  });
  return rising === undefined ? null : `${rising.name} ${rising.step}`;
}

/** Null where the fit keeps its promise; otherwise the step that raises the likelihood from a point not stationary. */
export const unsettledStep = (table: FittedTable): string | null => (hasStationaryGradient(table) ? null : (risingStep(table) ?? null));
