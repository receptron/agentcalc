/**
 * SPECTROGRAM: scipy.signal.spectrogram in mode "psd" as 1.18.1 computes it. The segments are cut and scaled as
 * WELCH's are, and each segment's one-sided power is kept, not averaged. Pure.
 */

import { fitsInSheet } from "../cellArray";
import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { binScale, segmentStarts, segmentTransform, type SegmentPlan } from "./welch-math";

/** The power of each one-sided bin of the segment starting at `start`, |X|² scaled as WELCH scales it. */
function segmentPower(values: readonly number[], start: number, plan: SegmentPlan, scales: readonly number[]): number[] {
  const { re, im } = segmentTransform(values, start, plan);
  return scales.map((scale, bin) => ((re[bin] ?? 0) ** 2 + (im[bin] ?? 0) ** 2) * scale);
}

/** The grid: a blank corner, segment-centre times along the first row, frequencies down the first column,
 *  each bin's power at each time. #NUM! past the sheet (which holds the work to about twice its cells), or
 *  for a power past the largest number. */
export function spectrogram(values: readonly number[], plan: SegmentPlan): CellValue[][] | SpreadsheetError {
  const starts = segmentStarts(values.length, plan);
  const bins = Math.floor(plan.length / 2) + 1;
  if (!fitsInSheet(bins + 1, starts.length + 1)) return NUM_ERROR;
  const scales = Array.from({ length: bins }, (_, bin) => binScale(plan, bin));
  const powers = starts.map((start) => segmentPower(values, start, plan, scales));
  if (!powers.every((column) => column.every(Number.isFinite))) return NUM_ERROR;
  const times = starts.map((start) => (start + plan.length / 2) / plan.fs);
  const rows = scales.map((_, bin) => [(bin * plan.fs) / plan.length, ...powers.map((column) => column[bin] ?? 0)]);
  return [["", ...times], ...rows];
}
