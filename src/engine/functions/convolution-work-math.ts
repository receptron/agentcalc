/**
 * The products np.convolve takes for the positions a transform keeps. Pure.
 */

/** Terms of the full convolution of `seriesLength` points with `kernelLength` at position k. */
export const termsAt = (seriesLength: number, kernelLength: number, k: number): number =>
  Math.max(0, Math.min(seriesLength - 1, k) - Math.max(0, k - kernelLength + 1) + 1);

/** Which of a position's `count` terms np.convolve sums t-th, the first counted from the series' start: it walks
 *  the longer operand forward, so a kernel longer than the series takes the series backward. */
export const convolutionTermOrder =
  (seriesLength: number, kernelLength: number, count: number) =>
  (term: number): number =>
    kernelLength > seriesLength ? count - 1 - term : term;

/** The products of the `count` positions from `first` on. */
export const convolutionProducts = (seriesLength: number, kernelLength: number, first: number, count: number): number =>
  Array.from({ length: count }, (_, offset) => termsAt(seriesLength, kernelLength, first + offset)).reduce((total, terms) => total + terms, 0);
