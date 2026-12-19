/**
 * numpy's sums of float64 arrays, to the last bit: `np.add.reduce` adds pairwise (`pairwise_sum` in
 * numpy's loop utilities), eight running sums at a time within a block, so a mean or a standard
 * deviation computed by numpy rounds differently from a sum taken left to right.
 */

/** Below this many values numpy adds them one by one. */
const UNROLL = 8;
/** At most this many values are summed in one block; longer runs are halved. */
const BLOCK = 128;

/** The sum of eight running sums, paired as numpy pairs them. */
const pairedEight = (sums: readonly number[]): number =>
  (sums[0] ?? 0) + (sums[1] ?? 0) + ((sums[2] ?? 0) + (sums[3] ?? 0)) + ((sums[4] ?? 0) + (sums[5] ?? 0) + ((sums[6] ?? 0) + (sums[7] ?? 0)));

/** One block of at most BLOCK values: eight running sums over the whole groups of eight, then the rest one by one. */
function blockSum(values: readonly number[]): number {
  const whole = values.length - (values.length % UNROLL);
  const sums = values.slice(0, UNROLL).map((first, lane) => {
    const lanes = Array.from({ length: whole / UNROLL - 1 }, (_, group) => values[(group + 1) * UNROLL + lane] ?? 0);
    return lanes.reduce((sum, value) => sum + value, first);
  });
  return values.slice(whole).reduce((sum, value) => sum + value, pairedEight(sums));
}

/** numpy's `np.sum` of float64 values. */
export function numpySum(values: readonly number[]): number {
  if (values.length < UNROLL) return values.reduce((sum, value) => sum + value, 0);
  if (values.length <= BLOCK) return blockSum(values);
  const half = Math.floor(values.length / 2);
  const split = half - (half % UNROLL);
  return numpySum(values.slice(0, split)) + numpySum(values.slice(split));
}

/** numpy's `np.mean`. */
export const numpyMean = (values: readonly number[]): number => numpySum(values) / values.length;

/** A way of adding values, as numpy adds them in one reduction. */
export type Summing = (values: readonly number[]) => number;

/** numpy's std with ddof, its sums taken by `sum`: the deviations from the mean squared, summed and divided by n − ddof. */
export const stdSummedBy =
  (sum: Summing) =>
  (values: readonly number[], ddof: number): number => {
    const mean = sum(values) / values.length;
    return Math.sqrt(sum(values.map((value) => (value - mean) * (value - mean))) / (values.length - ddof));
  };

/** numpy's `np.std` with ddof (0, the population's, unless given). */
export const numpyStd = (values: readonly number[], ddof = 0): number => stdSummedBy(numpySum)(values, ddof);
