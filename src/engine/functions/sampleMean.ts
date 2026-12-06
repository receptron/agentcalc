/**
 * The mean of a sample. A sample whose values are all the same is that value exactly: summing it
 * and dividing leaves rounding (five 28.67s give a mean 3.6E-15 off), which makes its variance a
 * tiny positive number where it is 0. Any other sample is summed (by `sum`, plainly unless given) and divided.
 */
const plainSum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

export function sampleMean(values: readonly number[], sum: (values: readonly number[]) => number = plainSum): number {
  const first = values[0];
  const withoutSpread = first !== undefined && values.every((value) => Object.is(value, first));
  if (withoutSpread) return first === 0 ? 0 : first;
  return sum(values) / values.length;
}
