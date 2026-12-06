/**
 * The mean of a sample. A sample whose values are all the same is that value exactly: summing it
 * and dividing leaves rounding (five 28.67s give a mean 3.6E-15 off), which makes its variance a
 * tiny positive number where it is 0. Any other sample is summed and divided.
 */

type Summing = (values: readonly number[]) => number;

const plainSum: Summing = (values) => values.reduce((sum, value) => sum + value, 0);

/** The mean of a sample whose spread values are added by `sum`. */
export const meanSummedBy =
  (sum: Summing) =>
  (values: readonly number[]): number => {
    const first = values[0];
    const withoutSpread = first !== undefined && values.every((value) => Object.is(value, first));
    if (withoutSpread) return first === 0 ? 0 : first;
    return sum(values) / values.length;
  };

export const sampleMean = meanSummedBy(plainSum);
