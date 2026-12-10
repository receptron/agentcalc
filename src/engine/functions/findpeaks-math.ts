/**
 * The rules of FINDPEAKS, as scipy's `signal.find_peaks(x, height, distance, prominence)` finds and
 * filters local maxima (0-based indices here; the handler adds 1).
 */

/** A peak: its index and its prominence. */
export interface Peak {
  index: number;
  prominence: number;
}

/** The filters scipy applies, each left out when undefined. */
export interface PeakFilters {
  height?: number;
  distance?: number;
  prominence?: number;
}

const at = (x: readonly number[], index: number): number => x[index] ?? Number.NaN;

/** The first index after i whose value differs from x[i], or the last index (walked as scipy walks it, so the work stays linear). */
function plateauEnd(x: readonly number[], i: number): number {
  let end = i + 1;
  while (end < x.length - 1 && x[end] === x[i]) end += 1;
  return end;
}

/**
 * scipy's _local_maxima_1d: a rise then a fall, a flat top's middle rounded down; never the first
 * or last point. A plateau is skipped only when it is a peak: a rise after it may start the next.
 */
export function localMaxima(x: readonly number[]): number[] {
  const found: number[] = [];
  const state = { resumeAt: 1 };
  x.forEach((value, i) => {
    if (i < state.resumeAt || i >= x.length - 1 || !(at(x, i - 1) < value)) return;
    const end = plateauEnd(x, i);
    if (!(at(x, end) < value)) return;
    found.push(Math.floor((i + end - 1) / 2));
    state.resumeAt = end + 1;
  });
  return found;
}

/** The lowest value from the peak outwards (step −1 or 1) until a value above the peak's. */
function lowestBeside(x: readonly number[], peak: number, step: 1 | -1): number {
  const top = at(x, peak);
  let lowest = top;
  for (let index = peak; index >= 0 && index < x.length && at(x, index) <= top; index += step) lowest = Math.min(lowest, at(x, index));
  return lowest;
}

/** scipy's peak_prominences with no window: the peak less the higher of the two lowest points beside it. */
export const prominence = (x: readonly number[], peak: number): number => at(x, peak) - Math.max(lowestBeside(x, peak, -1), lowestBeside(x, peak, 1));

/** Peak positions (into peaks) from the highest down; among equal heights the later first, as numpy's stable argsort. */
const highestFirst = (x: readonly number[], peaks: readonly number[]): number[] =>
  peaks.map((_, position) => position).toSorted((a, b) => at(x, peaks[b] ?? 0) - at(x, peaks[a] ?? 0) || b - a);

/** scipy's _select_by_peak_distance: each peak still kept, highest first, removes its neighbours closer than ceil(distance). */
function selectByDistance(x: readonly number[], peaks: readonly number[], distance: number): number[] {
  const reach = Math.ceil(distance);
  const kept = peaks.map(() => true);
  const removeNear = (position: number, step: 1 | -1): void => {
    const peak = peaks[position] ?? 0;
    for (let other = position + step; other >= 0 && other < peaks.length && Math.abs((peaks[other] ?? 0) - peak) < reach; other += step) kept[other] = false;
  };
  highestFirst(x, peaks).forEach((position) => {
    if (!kept[position]) return;
    removeNear(position, -1);
    removeNear(position, 1);
  });
  return peaks.filter((_, position) => kept[position]);
}

/** find_peaks: the local maxima, then the height, distance and prominence filters in scipy's order. */
export function findPeaks(x: readonly number[], { height, distance, prominence: least }: PeakFilters): Peak[] {
  const tall = localMaxima(x).filter((peak) => height === undefined || at(x, peak) >= height);
  const apart = distance === undefined ? tall : selectByDistance(x, tall, distance);
  const peaks = apart.map((index) => ({ index, prominence: prominence(x, index) }));
  return least === undefined ? peaks : peaks.filter((peak) => peak.prominence >= least);
}
