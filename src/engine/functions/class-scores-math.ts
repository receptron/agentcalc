/**
 * A classifier's answer from its per-class scores: probabilities from log-scores by the softmax (shifted by the
 * largest, as scikit-learn computes it), and the predicted class as the first with the largest probability (numpy's
 * argmax over the classes in sorted order). Pure.
 */

/** exp(score − max) normalised to sum to 1. */
export function softmax(scores: readonly number[]): number[] {
  const largest = Math.max(...scores);
  const shifted = scores.map((score) => Math.exp(score - largest));
  const total = shifted.reduce((sum, value) => sum + value, 0);
  return shifted.map((value) => value / total);
}

/** The index of the first largest value. */
export const firstLargest = (values: readonly number[]): number => values.reduce((best, value, at) => (value > (values[best] ?? -Infinity) ? at : best), 0);
