/**
 * scipy.signal.decimate(x, q, n, ftype, zero_phase=): the series low-pass filtered against aliasing and every
 * q-th value kept. "iir" is a Chebyshev type I filter (order 8, 0.05 dB ripple, cutoff 0.8/q); "fir" is
 * firwin(n + 1, 1/q) with a Hamming window, n = 20·q by default.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { filterForwardBackward, runFilter } from "./filter-run-math";
import { firwin } from "./fir-design-math";
import { designIir } from "./iir-design-math";
import { resampledThrough } from "./polyphase-resample-math";
import { upfirdnSamples } from "./upfirdn-math";

export const DECIMATE_FILTERS = ["iir", "fir"] as const;
export type DecimateFilter = (typeof DECIMATE_FILTERS)[number];

const IIR_ORDER = 8;
const IIR_RIPPLE_DB = 0.05;
const IIR_CUTOFF = 0.8;
const FIR_HALF_LENGTH_PER_Q = 10;

const everyQth = (values: readonly number[], q: number): number[] => values.filter((_, i) => i % q === 0);

function iirDecimated(x: readonly number[], q: number, order: number, zeroPhase: boolean): number[] | SpreadsheetError {
  const sections = designIir(order, [IIR_CUTOFF / q], "lowpass", { kind: "cheby1", ripple: IIR_RIPPLE_DB });
  if (isSpreadsheetErrorValue(sections)) return sections;
  const filtered = zeroPhase ? filterForwardBackward({ sections }, x) : runFilter({ sections }, x);
  return isSpreadsheetErrorValue(filtered) ? filtered : everyQth(filtered, q);
}

/** Zero phase goes through resample_poly with the taps as its filter, as scipy does; otherwise upfirdn's first ⌈length(x)/q⌉. */
function firDecimated(x: readonly number[], q: number, order: number, zeroPhase: boolean): number[] | SpreadsheetError {
  const taps = firwin(order + 1, [1 / q], "hamming", true);
  if (isSpreadsheetErrorValue(taps)) return taps;
  if (zeroPhase) return resampledThrough(x, 1, q, taps, Math.floor((taps.length - 1) / 2), x.length);
  return upfirdnSamples(taps, x, { up: 1, down: q }, 0, Math.ceil(x.length / q));
}

/** DECIMATE: #NUM! for a q that is not a whole number of at least 1, an n not a whole number of at least 0, or a filter scipy cannot design;
 *  #N/A for a zero-phase IIR run on a series no longer than its padding, as scipy refuses it. */
export function decimated(x: readonly number[], q: number, order: number | undefined, filter: DecimateFilter, zeroPhase: boolean): number[] | SpreadsheetError {
  if (!Number.isInteger(q) || q < 1) return NUM_ERROR;
  if (order !== undefined && (!Number.isInteger(order) || order < 0)) return NUM_ERROR;
  if (filter === "iir") return iirDecimated(x, q, order ?? IIR_ORDER, zeroPhase);
  return firDecimated(x, q, order ?? 2 * FIR_HALF_LENGTH_PER_Q * q, zeroPhase);
}
