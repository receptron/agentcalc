/**
 * The segment arguments WELCH, CSD, COHERENCE and SPECTROGRAM read after their series: fs, nperseg, noverlap,
 * window, detrend and scaling, as scipy.signal reads them. Only the window and the overlap default differ.
 */

import type { FunctionContext } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { DETRENDS, SCALINGS } from "./periodogram-math";
import { optionalNumberArg, type Read } from "./table-args";
import type { SegmentPlan } from "./welch-math";
import { windowArg } from "./window-arg";
import { windowValues, type WindowChoice } from "./window-math";
import { wordArg } from "./wordArg";

// scipy.signal's default segment length, shortened to the series when that is shorter.
const DEFAULT_NPERSEG = 256;

export interface PlanDefaults {
  window: WindowChoice;
  overlapOf: (length: number) => number;
}

/** scipy.signal.welch's: hann, and half the segment overlapping. */
export const WELCH_DEFAULTS: PlanDefaults = { window: "hann", overlapOf: (length) => Math.floor(length / 2) };

/** A count truncated as scipy's int() truncates, `fallback` when left out. */
function truncatedArg(args: string[], context: FunctionContext, at: number, fallback: number): Read<number> {
  const value = optionalNumberArg(args, context, at, fallback);
  if (isSpreadsheetErrorValue(value)) return value;
  return Number.isFinite(value) ? Math.trunc(value) : NUM_ERROR;
}

/** fs, nperseg and noverlap from `fsAt` on: fs above 0 (1 by default), nperseg 1 … n (min(256, n) by
 *  default), noverlap below nperseg (the defaults' overlap by default); #NUM! otherwise. */
function segmentSizes(
  args: string[],
  context: FunctionContext,
  fsAt: number,
  count: number,
  defaults: PlanDefaults,
): Read<{ fs: number; length: number; overlap: number }> {
  const fs = optionalNumberArg(args, context, fsAt, 1);
  if (isSpreadsheetErrorValue(fs)) return fs;
  const length = truncatedArg(args, context, fsAt + 1, Math.min(DEFAULT_NPERSEG, count));
  if (isSpreadsheetErrorValue(length)) return length;
  const overlap = truncatedArg(args, context, fsAt + 2, defaults.overlapOf(length));
  if (isSpreadsheetErrorValue(overlap)) return overlap;
  const valid = fs > 0 && Number.isFinite(fs) && length >= 1 && length <= count && overlap < length;
  return valid ? { fs, length, overlap } : NUM_ERROR;
}

/** The segment plan read from `fsAt` on: sizes, window, detrend ("constant"), scaling ("density"). */
export function segmentPlan(args: string[], context: FunctionContext, fsAt: number, count: number, defaults: PlanDefaults): Read<SegmentPlan> {
  const sizes = segmentSizes(args, context, fsAt, count, defaults);
  if (isSpreadsheetErrorValue(sizes)) return sizes;
  const choice = windowArg(args, context, fsAt + 3, defaults.window);
  if (isSpreadsheetErrorValue(choice)) return choice;
  const detrend = wordArg(args, context, fsAt + 4, DETRENDS, "constant");
  if (isSpreadsheetErrorValue(detrend)) return detrend;
  const scaling = wordArg(args, context, fsAt + 5, SCALINGS, "density");
  if (isSpreadsheetErrorValue(scaling)) return scaling;
  const window = windowValues(choice, sizes.length, false);
  return window === null ? NUM_ERROR : { ...sizes, window, detrend, scaling };
}
