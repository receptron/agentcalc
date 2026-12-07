/**
 * Where FORECAST.ETS's target falls on a series' grid, and the forecast and interval half-width read there,
 * following formulon's `forecast_ets_lazy.cpp` and `ets_series.cpp` (Apache-2.0,
 * https://github.com/libraz/formulon), which reproduce Excel's recorded answers.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { divZero } from "./etsBits";
import { calendarPlace, type GridPlace } from "./etsCalendar";
import { forecastSteps, mul, roundAway, varianceAtStep, zeroIfNegligible, type HoltWintersFit } from "./etsHoltWinters";
import type { Timeline } from "./etsStep";

/** The furthest whole step past the last value Excel forecasts. */
export const MAX_HORIZON_STEPS = 2147483647;
const MAX_WHOLE_COUNT = 2 ** 53;
const SEASONALITY_LENGTH_PERCENT = 70;
const PERCENT = 100;
// A position within a thousandth of a step of a whole step is that step.
const SNAP_SCALE = 1000;

/** The season's length the fit runs with (1 for none): `detected` for the argument 1 (0 when none was
 *  found), none for 0 or an argument covering at least 70% of the `length` values, else the argument. */
export function seasonLength(seasonality: number, length: number, detected: () => number): number {
  if (seasonality === 1) return Math.max(detected(), 1);
  return seasonality === 0 || seasonality >= Math.floor((SEASONALITY_LENGTH_PERCENT * length) / PERCENT) ? 1 : seasonality;
}

/** A target placed on the grid: its position in steps past the last value, that position's whole part
 *  (toward zero), and whether it lies between two steps. */
export interface TargetPosition {
  position: number;
  steps: number;
  interpolated: boolean;
}

/** `target` on a grid of fixed steps `step` apart ending at `lastTime`. */
function fixedPlace(target: number, lastTime: number, step: number): GridPlace {
  const raw = divZero(target - lastTime, step);
  const whole = roundAway(raw);
  const between = whole !== raw && mul(Math.abs(whole - raw), SNAP_SCALE) > 1;
  return { position: whole === raw || between ? raw : whole, interpolated: between };
}

/** A place on the grid as a target position; #NUM! past the furthest step forecast. */
function positionOf(place: GridPlace): TargetPosition | SpreadsheetError {
  const { position, interpolated: between } = place;
  if (!(Math.abs(position) < MAX_WHOLE_COUNT) || position > MAX_HORIZON_STEPS) return NUM_ERROR;
  return { position, steps: Math.trunc(position), interpolated: between };
}

/** `target` on a grid ending at `lastTime`, `step` apart; #NUM! past the furthest step forecast. */
export const targetPosition = (target: number, lastTime: number, step: number): TargetPosition | SpreadsheetError =>
  positionOf(fixedPlace(target, lastTime, step));

/** `target` on `timeline`'s grid, by calendar months when it steps by months; #VALUE! for a zero step. */
export function targetOnTimeline(target: number, timeline: Timeline): TargetPosition | SpreadsheetError {
  if (timeline.step === 0) return VALUE_ERROR;
  const place = timeline.months >= 1 ? calendarPlace(timeline.months, timeline.last, target) : fixedPlace(target, timeline.last, timeline.step);
  return isSpreadsheetErrorValue(place) ? place : positionOf(place);
}

/** The value at `position` on the line from (`steps`, `atSteps`) to (`steps` + 1, `atNext`). */
function interpolated(steps: number, atSteps: number, atNext: number, position: number): number {
  const span = steps + 1 - steps;
  return ((position - steps) * (atNext - atSteps)) / span + atSteps;
}

const finiteOrNum = (value: number): number | SpreadsheetError => (Number.isFinite(value) ? value : NUM_ERROR);

/** The forecast at `target` of a fit to `length` values; #NUM! a step or more before the first value. */
export function forecastAtTarget(fit: HoltWintersFit, length: number, target: TargetPosition): number | SpreadsheetError {
  const { steps, position } = target;
  if (steps <= -length) return NUM_ERROR;
  const atSteps = forecastSteps(fit, steps);
  const forecast = target.interpolated ? interpolated(steps, atSteps, forecastSteps(fit, steps + 1), position) : atSteps;
  return finiteOrNum(zeroIfNegligible(fit, forecast));
}

/** The forecast error's variance at `target` (past the last value). */
function varianceAtTarget(fit: HoltWintersFit, { steps, position, interpolated: between }: TargetPosition): number {
  if (steps === 0) return interpolated(0, 0, varianceAtStep(fit, 1), position);
  const atSteps = varianceAtStep(fit, steps);
  return between ? interpolated(steps, atSteps, varianceAtStep(fit, steps + 1), position) : atSteps;
}

/** The interval half-width z·√variance at `target`; #NUM! at or before the last value. */
export function intervalAtTarget(fit: HoltWintersFit, target: TargetPosition, z: number): number | SpreadsheetError {
  if (target.steps < 0 || (target.steps === 0 && !target.interpolated)) return NUM_ERROR;
  const variance = varianceAtTarget(fit, target);
  return finiteOrNum(z * (variance > 0 ? Math.sqrt(variance) : 0));
}
