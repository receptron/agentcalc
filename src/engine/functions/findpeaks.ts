/**
 * FINDPEAKS: not an Excel function; scipy's `signal.find_peaks` over a series read as ZSCORE reads
 * it. The rules live in findpeaks-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { CALC_ERROR, NUM_ERROR, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { findPeaks, type PeakFilters } from "./findpeaks-math";
import { isLeftOut, numberArg, type Read } from "./table-args";
import { seriesArg } from "./time-series";

const HEIGHT_AT = 1;
const DISTANCE_AT = 2;
const PROMINENCE_AT = 3;
/** scipy refuses a distance below one point. */
const LEAST_DISTANCE = 1;

/** A filter's number, or undefined when it is left out. */
const filterArg = (args: string[], context: FunctionContext, index: number): Read<number | undefined> =>
  isLeftOut(args, index) ? undefined : numberArg(args, context, index);

const asNumber = (value: Read<number | undefined>): number | undefined => (typeof value === "number" ? value : undefined);

function filtersArg(args: string[], context: FunctionContext): Read<PeakFilters> {
  const [height, distance, prominence] = [HEIGHT_AT, DISTANCE_AT, PROMINENCE_AT].map((index) => filterArg(args, context, index));
  const error = [height, distance, prominence].find(isSpreadsheetErrorValue);
  if (error) return error;
  if (typeof distance === "number" && !(distance >= LEAST_DISTANCE)) return NUM_ERROR;
  return { height: asNumber(height), distance: asNumber(distance), prominence: asNumber(prominence) };
}

// FINDPEAKS(values, [height], [distance], [prominence])
const findPeaksHandler: FunctionHandler = (args, context) => {
  const series = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(series)) return series;
  const filters = filtersArg(args, context);
  if (isSpreadsheetErrorValue(filters)) return filters;
  const peaks = findPeaks(series.values, filters);
  return peaks.length === 0 ? CALC_ERROR : peaks.map(({ index, prominence }) => [index + 1, series.values[index] ?? 0, prominence]);
};

functionRegistry.register({
  name: "FINDPEAKS",
  handler: findPeaksHandler,
  minArgs: 1,
  maxArgs: 4,
  category: "Statistical",
  spills: true,
  description:
    "The local maxima of a series as scipy's signal.find_peaks: one row per peak with its 1-based position, value and prominence; at least height, at least distance points apart (the higher kept), at least prominence, each filter left out to skip it (not an Excel function)",
  examples: ["FINDPEAKS(B2:B100)", "FINDPEAKS(B2:B100, , 5, 2)"],
});
