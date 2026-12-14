/**
 * SPECTROGRAM: scipy.signal.spectrogram in mode "psd" as 1.18.1 computes it. The segments are cut and scaled as
 * WELCH's are, and each segment's one-sided power is kept, not averaged. Pure.
 */

import { fitsInSheet } from "../cellArray";
import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { isEdgeBin, segmentStarts, segmentTransform, windowScale, type SegmentPlan } from "./welch-math";

/** The power of each one-sided bin of the segment starting at `start`: |X|² scaled, then doubled, in scipy's order. */
function segmentPower(values: readonly number[], start: number, plan: SegmentPlan, bins: number): number[] {
  const { re, im } = segmentTransform(values, start, plan);
  const scale = windowScale(plan);
  return Array.from({ length: bins }, (_, bin) => {
    const power = ((re[bin] ?? 0) ** 2 + (im[bin] ?? 0) ** 2) * scale;
    return isEdgeBin(plan, bin) ? power : 2 * power;
  });
}

/** numpy's rfftfreq: bin · 1/(n·(1/fs)), which stays finite where bin·fs would overflow. */
const binFrequency = (bin: number, plan: SegmentPlan): number => bin * (1 / (plan.length * (1 / plan.fs)));

const isFiniteCell = (cell: CellValue): boolean => typeof cell !== "number" || Number.isFinite(cell);

/** The grid: a blank corner, segment-centre times along the first row, frequencies down the first column,
 *  each bin's power at each time. #NUM! past the sheet (which holds the work to about twice its cells), or
 *  for a time, frequency or power past the largest number. */
export function spectrogram(values: readonly number[], plan: SegmentPlan): CellValue[][] | SpreadsheetError {
  const starts = segmentStarts(values.length, plan);
  const bins = Math.floor(plan.length / 2) + 1;
  if (!fitsInSheet(bins + 1, starts.length + 1)) return NUM_ERROR;
  const powers = starts.map((start) => segmentPower(values, start, plan, bins));
  const times = starts.map((start) => (start + plan.length / 2) / plan.fs);
  const rows = Array.from({ length: bins }, (_, bin) => [binFrequency(bin, plan), ...powers.map((column) => column[bin] ?? 0)]);
  const grid = [["", ...times], ...rows];
  return grid.every((row) => row.every(isFiniteCell)) ? grid : NUM_ERROR;
}
