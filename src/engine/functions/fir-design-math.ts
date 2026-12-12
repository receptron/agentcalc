/**
 * FIRWIN: scipy.signal.firwin's window method. The ideal response's bands (sums of sincs), tapered by a
 * symmetric window and scaled to gain 1 at the first passband's centre. Pure.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { windowValues, type WindowChoice } from "./window-math";

/** pass_zero as a flag, or as one of the band names scipy also takes for it. */
export const FIR_BANDS = ["lowpass", "highpass", "bandpass", "bandstop"] as const;
type FirBand = (typeof FIR_BANDS)[number];
export type PassZero = boolean | FirBand;

// Taps beyond this are refused: each costs a pass over every band, and no window needs more.
const MAX_TAPS = 100_000;

/** numpy's normalised sinc, sin(πx)/(πx), 1 at 0. */
const sinc = (x: number): number => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));

/** Whether the band name fits the number of cutoffs, and the flag it stands for. */
function passesZero(passZero: PassZero, cutoffs: number): boolean | null {
  if (typeof passZero === "boolean") return passZero;
  const single = passZero === "lowpass" || passZero === "highpass";
  if (single ? cutoffs !== 1 : cutoffs < 2) return null;
  return passZero === "lowpass" || passZero === "bandstop";
}

/** The band edges as (left, right) pairs on 0 … 1, the Nyquist frequency at 1. */
function bandsOf(cutoff: readonly number[], passZero: boolean, passNyquist: boolean): [number, number][] {
  const edges = [...(passZero ? [0] : []), ...cutoff, ...(passNyquist ? [1] : [])];
  return Array.from({ length: edges.length / 2 }, (_, i) => [edges[2 * i] ?? 0, edges[2 * i + 1] ?? 0]);
}

/** The frequency firwin scales to gain 1: 0, the Nyquist frequency, or the first passband's centre. */
const scaleFrequency = ([left, right]: [number, number]): number => (left === 0 ? 0 : right === 1 ? 1 : (left + right) / 2);

const validCutoffs = (cutoff: readonly number[]): boolean =>
  cutoff.length > 0 && cutoff.every((value, i) => value > 0 && value < 1 && (i === 0 || value > (cutoff[i - 1] ?? 0)));

/** firwin(numtaps, cutoff, window, pass_zero) with cutoff normalised to the Nyquist frequency: #NUM! for
 *  cutoffs outside (0, 1) or not rising, a band name that does not fit them, a non-whole number of taps
 *  outside 1 … MAX_TAPS, or an even number of taps that would pass the Nyquist frequency. */
export function firwin(taps: number, cutoff: readonly number[], window: WindowChoice, passZeroArgument: PassZero): number[] | SpreadsheetError {
  const passZero = passesZero(passZeroArgument, cutoff.length);
  if (passZero === null || !validCutoffs(cutoff) || !Number.isInteger(taps) || taps < 1 || taps > MAX_TAPS) return NUM_ERROR;
  const passNyquist = (cutoff.length % 2 === 0) === passZero;
  if (passNyquist && taps % 2 === 0) return NUM_ERROR;
  const bands = bandsOf(cutoff, passZero, passNyquist);
  const positions = Array.from({ length: taps }, (_, i) => i - (taps - 1) / 2);
  const tapers = windowValues(window, taps, true);
  if (tapers === null) return NUM_ERROR;
  const ideal = positions.map((m) => bands.reduce((sum, [left, right]) => sum + right * sinc(right * m) - left * sinc(left * m), 0));
  const tapered = ideal.map((value, i) => value * (tapers[i] ?? 0));
  const frequency = scaleFrequency(bands[0] ?? [0, 0]);
  const gain = tapered.reduce((sum, value, i) => sum + value * Math.cos(Math.PI * (positions[i] ?? 0) * frequency), 0);
  return gain === 0 || !Number.isFinite(gain) ? NUM_ERROR : tapered.map((value) => value / gain);
}
