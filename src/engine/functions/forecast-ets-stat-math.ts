/**
 * FORECAST.ETS.STAT's statistics of a fitted model: its smoothing parameters, the errors of its
 * one-step forecasts, and the timeline's step. Pure: the fit, the forecasts, the series and its step in.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { EtsFit, OneStep } from "./forecast-ets-math";
import { sampleMean } from "./sampleMean";

/** What a statistic is read from. */
export interface EtsStatisticInputs {
  fit: EtsFit;
  forecasts: readonly OneStep[];
  values: readonly number[];
  step: number;
}

const absoluteError = ({ actual, predicted }: OneStep): number => Math.abs(actual - predicted);
const meanAbsoluteError = ({ forecasts }: EtsStatisticInputs): number => sampleMean(forecasts.map(absoluteError));

/** The mean absolute change from one value to the next: the error of forecasting each value by the one before. */
const naiveError = (values: readonly number[]): number => sampleMean(values.slice(1).map((value, index) => Math.abs(value - (values[index] ?? value))));

function scaledError(inputs: EtsStatisticInputs): number | SpreadsheetError {
  const naive = naiveError(inputs.values);
  return naive === 0 ? DIV_ZERO_ERROR : meanAbsoluteError(inputs) / naive;
}

/** |error| over the mean of |actual| and |forecast|, 0 where both are 0. */
function symmetricShare(step: OneStep): number {
  const scale = (Math.abs(step.actual) + Math.abs(step.predicted)) / 2;
  return scale === 0 ? 0 : absoluteError(step) / scale;
}

const rootMeanSquare = ({ forecasts }: EtsStatisticInputs): number =>
  Math.sqrt(sampleMean(forecasts.map(({ actual, predicted }) => (actual - predicted) ** 2)));

// statistic_type 1 to 8, in Excel's order.
const STATISTICS: readonly ((inputs: EtsStatisticInputs) => number | SpreadsheetError)[] = [
  ({ fit }) => fit.smoothing.alpha,
  ({ fit }) => fit.smoothing.beta,
  ({ fit }) => fit.smoothing.gamma,
  scaledError,
  ({ forecasts }) => sampleMean(forecasts.map(symmetricShare)),
  meanAbsoluteError,
  rootMeanSquare,
  ({ step }) => step,
];

/** The statistic numbered `type` (its whole part, 1 to 8); #NUM! for any other number. */
export function etsStatistic(type: number, inputs: EtsStatisticInputs): number | SpreadsheetError {
  const statistic = STATISTICS[Math.trunc(type) - 1];
  return type >= 1 && statistic ? statistic(inputs) : NUM_ERROR;
}
