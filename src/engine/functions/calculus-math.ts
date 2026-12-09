/**
 * TRAPEZOID and GRADIENT over sampled points, as numpy's `trapezoid` and `gradient` (edge_order=1)
 * compute them. Positions left out are the points' indices.
 */

import { DIV_ZERO_ERROR, NA_ERROR, VALUE_ERROR, finiteOrNum, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";

const indices = (length: number): number[] => Array.from({ length }, (_, index) => index);

/** The steps between neighbouring positions. */
const stepsOf = (positions: readonly number[]): number[] => positions.slice(1).map((position, index) => position - (positions[index] ?? 0));

/** TRAPEZOID: the trapezoidal area under `values` over `positions`; another length than the values is #N/A. */
export function trapezoidArea(values: readonly number[], positions: readonly number[] = indices(values.length)): number | SpreadsheetError {
  if (positions.length !== values.length) return NA_ERROR;
  const area = stepsOf(positions).reduce((sum, step, index) => sum + (step * ((values[index] ?? 0) + (values[index + 1] ?? 0))) / 2, 0);
  return finiteOrNum(area);
}

/** A rate of change, or #DIV/0! when it divides by a step of 0, or #NUM! past the largest number. */
const rate = (value: number, steps: readonly number[]): CellValue => (steps.includes(0) ? DIV_ZERO_ERROR : finiteOrNum(value));

/** The one-sided rate at an end, from the point and its neighbour `index + 1`. */
const endRate = (values: readonly number[], steps: readonly number[], index: number): CellValue => {
  const step = steps[index] ?? 0;
  return rate(((values[index + 1] ?? 0) - (values[index] ?? 0)) / step, [step]);
};

/** The second-order central rate at an inner point, numpy's formula for unequal steps before and after. */
function innerRate(values: readonly number[], steps: readonly number[], index: number): number {
  const before = steps[index - 1] ?? 0;
  const after = steps[index] ?? 0;
  const previousWeight = -after / (before * (before + after));
  const ownWeight = (after - before) / (before * after);
  const nextWeight = before / (after * (before + after));
  return previousWeight * (values[index - 1] ?? 0) + ownWeight * (values[index] ?? 0) + nextWeight * (values[index + 1] ?? 0);
}

/** numpy takes the plain central difference when every step is the same. */
const evenRate = (values: readonly number[], step: number, index: number): number => ((values[index + 1] ?? 0) - (values[index - 1] ?? 0)) / (2 * step);

/** GRADIENT: the rate of change at each point; fewer than two points is #VALUE!, positions of another length #N/A. */
export function gradient(values: readonly number[], positions: readonly number[] = indices(values.length)): CellValue[] | SpreadsheetError {
  if (positions.length !== values.length) return NA_ERROR;
  if (values.length < 2) return VALUE_ERROR;
  const steps = stepsOf(positions);
  const isEven = steps.every((step) => step === steps[0]);
  const last = values.length - 1;
  return values.map((_, index) => {
    if (index === 0) return endRate(values, steps, 0);
    if (index === last) return endRate(values, steps, last - 1);
    const around = [steps[index - 1] ?? 0, steps[index] ?? 0];
    return rate(isEven ? evenRate(values, steps[0] ?? 0, index) : innerRate(values, steps, index), around);
  });
}
