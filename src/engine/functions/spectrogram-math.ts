/**
 * SPECTROGRAM: scipy.signal.spectrogram as 1.18.1 computes it. The segments are cut and scaled as WELCH's are.
 * Mode "psd" keeps each segment's one-sided power, not averaged; the other modes keep its short-time Fourier
 * transform scaled by the square root of the same scale, undoubled: as complex text ("complex"), its modulus
 * ("magnitude"), its angle ("angle"), or the angle unwrapped down the frequencies ("phase"). Pure.
 */

import { fitsInSheet } from "../cellArray";
import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { writeComplex } from "./complex-math";
import { unroundedFourierTransform } from "./fft-math";
import { unwrapped } from "./phase-unwrap-math";
import { scaledBinAngle, type ComplexBin } from "./scaled-angle-math";
import { isEdgeBin, segmentStarts, segmentTransform, windowedSegment, windowScale, type SegmentPlan } from "./welch-math";

export const SPECTROGRAM_MODES = ["psd", "complex", "magnitude", "angle", "phase"] as const;
export type SpectrogramMode = (typeof SPECTROGRAM_MODES)[number];

interface ScaledColumn {
  bins: ComplexBin[];
  reworked: boolean[];
  factor: number;
}

/** The power of each one-sided bin of the segment starting at `start`: |X|² scaled, then doubled, in scipy's order. */
function segmentPower(values: readonly number[], start: number, plan: SegmentPlan, bins: number): number[] {
  const { re, im } = segmentTransform(values, start, plan);
  const scale = windowScale(plan);
  return Array.from({ length: bins }, (_, bin) => {
    const power = ((re[bin] ?? 0) ** 2 + (im[bin] ?? 0) ** 2) * scale;
    return isEdgeBin(plan, bin) ? power : 2 * power;
  });
}

/** Each one-sided bin of the segment's transform, with √scale to scale it by; small parts kept as the
 *  butterflies leave them, as their angle depends on them. The edge bins' imaginary part is +0, as numpy's rfft
 *  leaves it. */
function segmentBins(values: readonly number[], start: number, plan: SegmentPlan, bins: number): ScaledColumn {
  const piece = windowedSegment(values, start, plan);
  const { re, im, reworked } = unroundedFourierTransform({ re: piece, im: piece.map(() => 0) });
  const unscaled = Array.from({ length: bins }, (_, bin) => ({ re: re[bin] ?? 0, im: isEdgeBin(plan, bin) ? 0 : (im[bin] ?? 0) }));
  return { bins: unscaled, reworked: reworked.slice(0, bins), factor: Math.sqrt(windowScale(plan)) };
}

const scaledBins = ({ bins, factor }: ScaledColumn): ComplexBin[] => bins.map((bin) => ({ re: bin.re * factor, im: bin.im * factor }));

/** One segment's column in `mode`; null where a part of a complex bin is past the largest number. */
function segmentColumn(values: readonly number[], start: number, plan: SegmentPlan, bins: number, mode: SpectrogramMode): CellValue[] | null {
  if (mode === "psd") return segmentPower(values, start, plan, bins);
  const column = segmentBins(values, start, plan, bins);
  const scaled = scaledBins(column);
  if (mode === "complex") return scaled.every((bin) => Number.isFinite(bin.re) && Number.isFinite(bin.im)) ? scaled.map((bin) => writeComplex(bin, "i")) : null;
  if (mode === "magnitude") return scaled.map((bin) => Math.hypot(bin.re, bin.im));
  const angles = column.bins.map((bin, at) => scaledBinAngle(bin, column.factor, column.reworked[at] ?? false));
  return mode === "phase" ? unwrapped(angles) : angles;
}

/** numpy's rfftfreq: bin · 1/(n·(1/fs)), which stays finite where bin·fs would overflow. */
const binFrequency = (bin: number, plan: SegmentPlan): number => bin * (1 / (plan.length * (1 / plan.fs)));

const isFiniteCell = (cell: CellValue): boolean => typeof cell !== "number" || Number.isFinite(cell);

/** The grid: a blank corner, segment-centre times along the first row, frequencies down the first column,
 *  each bin's value in `mode` at each time. #NUM! past the sheet (which holds the work to about twice its
 *  cells), or for a time, frequency or value past the largest number. */
export function spectrogram(values: readonly number[], plan: SegmentPlan, mode: SpectrogramMode = "psd"): CellValue[][] | SpreadsheetError {
  const starts = segmentStarts(values.length, plan);
  const bins = Math.floor(plan.length / 2) + 1;
  if (!fitsInSheet(bins + 1, starts.length + 1)) return NUM_ERROR;
  const columns = starts.map((start) => segmentColumn(values, start, plan, bins, mode));
  if (columns.some((column) => column === null)) return NUM_ERROR;
  const times = starts.map((start) => (start + plan.length / 2) / plan.fs);
  const rows = Array.from({ length: bins }, (_, bin) => [binFrequency(bin, plan), ...columns.map((column) => column?.[bin] ?? 0)]);
  const grid = [["", ...times], ...rows];
  return grid.every((row) => row.every(isFiniteCell)) ? grid : NUM_ERROR;
}
