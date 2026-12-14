/**
 * scipy.signal.upfirdn with zeros beyond the series (mode "constant", cval 0): the series upsampled by `up`
 * (up − 1 zeros after each value), filtered by the taps, and every `down`-th sample of that kept.
 */

/** Output sample `k`: Σ taps[k·down − i·up] · x[i], over the i where that tap exists, oldest value first as scipy adds. */
export function upfirdnAt(taps: readonly number[], x: readonly number[], up: number, down: number, k: number): number {
  const position = k * down;
  const first = Math.max(0, Math.ceil((position - taps.length + 1) / up));
  const last = Math.min(x.length - 1, Math.floor(position / up));
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, offset) => first + offset).reduce(
    (sum, i) => sum + (x[i] ?? 0) * (taps[position - i * up] ?? 0),
    0,
  );
}

/** The first `count` samples of upfirdn(taps, x, up, down) from sample `start` on. */
export const upfirdnSamples = (taps: readonly number[], x: readonly number[], up: number, down: number, start: number, count: number): number[] =>
  Array.from({ length: count }, (_, k) => upfirdnAt(taps, x, up, down, start + k));
