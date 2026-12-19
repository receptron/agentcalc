// What a GPR fit promises about where it stops: the projected analytic gradient within gtol, or, at a best-effort
// exit, no step of the coordinate search's sizes along any one log hyperparameter that raises the likelihood.

import { LARGEST_STEP, SHRINK, SMALLEST_STEP } from "../../src/engine/functions/coordinate-search-math.ts";
import { covarianceGradients } from "../../src/engine/functions/gp-kernel-gradient-math.ts";
import type { Adjustable, KernelSettings } from "../../src/engine/functions/gp-kernel-math.ts";
import { gpFit, likelihoodGradient } from "../../src/engine/functions/gp-regression-math.ts";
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

const likelihood = (table: FittedTable, settings: KernelSettings): number => {
  const fit = gpFit(settings, table.points, table.values);
  return isSpreadsheetErrorValue(fit) ? Number.NaN : fit.logMarginalLikelihood;
};

/** Whether −log likelihood's analytic gradient, projected onto the box, is within gtol at the fitted settings. */
export function hasStationaryGradient(table: FittedTable): boolean {
  const fit = gpFit(table.settings, table.points, table.values);
  if (isSpreadsheetErrorValue(fit)) return false;
  const gradient = likelihoodGradient(fit, covarianceGradients(table.settings, table.points, table.free)).map((slope) => -slope);
  const x = table.free.map((name) => Math.log(table.settings[name]));
  return isStationary({ x, gradient }, { lower: table.free.map(() => LOG_LOWER), upper: table.free.map(() => LOG_UPPER) });
}

/** The coordinate search's step sizes, from the largest down by halves to the smallest. */
const stepSizes = (size: number = LARGEST_STEP): number[] => (size < SMALLEST_STEP ? [] : [size, ...stepSizes(size * SHRINK)]);

/** A step of one free log hyperparameter, clamped into the bounds, that raises the likelihood; null where none does. */
export function risingStep(table: FittedTable): string | null {
  const reached = likelihood(table, table.settings);
  const steps = table.free.flatMap((name) => stepSizes().flatMap((size) => [-size, size].map((step) => ({ name, step }))));
  const rising = steps.find(({ name, step }) => {
    const moved = Math.exp(Math.min(Math.max(Math.log(table.settings[name]) + step, LOG_LOWER), LOG_UPPER));
    return moved !== table.settings[name] && likelihood(table, { ...table.settings, [name]: moved }) > reached;
  });
  return rising === undefined ? null : `${rising.name} ${rising.step}`;
}

/** Null where the fit keeps its promise; otherwise the step that raises the likelihood from a point not stationary. */
export const unsettledStep = (table: FittedTable): string | null => (hasStationaryGradient(table) ? null : (risingStep(table) ?? null));
