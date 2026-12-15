/**
 * The products np.convolve takes for the positions a transform keeps. Pure.
 */

/** Terms of the full convolution of `seriesLength` points with `kernelLength` at position k. */
export const termsAt = (seriesLength: number, kernelLength: number, k: number): number =>
  Math.max(0, Math.min(seriesLength - 1, k) - Math.max(0, k - kernelLength + 1) + 1);

/** The products of the `count` positions from `first` on. */
export const convolutionProducts = (seriesLength: number, kernelLength: number, first: number, count: number): number =>
  Array.from({ length: count }, (_, offset) => termsAt(seriesLength, kernelLength, first + offset)).reduce((total, terms) => total + terms, 0);
