/**
 * ISOTONIC, as scikit-learn's IsotonicRegression(increasing=…).fit_transform(x, y) answers it: the
 * non-decreasing (or non-increasing) sequence nearest y in least squares, taken in x's order. Points that
 * share an x are pooled first into their mean, so they share one fitted value; scikit-learn pools x closer
 * than 1e-15 too, where this pools only equal x. Pure.
 */

import { NA_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

interface Pooled {
  /** The distinct x in rising order, each with its points' mean y and their count. */
  means: number[];
  counts: number[];
  /** Each original point's place among the distinct x. */
  placeOf: number[];
}

/** The indices of the points in x's order. */
const sortedOrder = (xs: readonly number[]): number[] => xs.map((_, i) => i).toSorted((a, b) => (xs[a] ?? 0) - (xs[b] ?? 0));

/** The points pooled by x, as scikit-learn's `_make_unique` pools them: the mean y and the count per distinct x. */
function pooledByX(xs: readonly number[], ys: readonly number[]): Pooled {
  const groups: { sum: number; count: number }[] = [];
  const placeOf: number[] = xs.map(() => 0);
  sortedOrder(xs).forEach((index, rank, order) => {
    const isNew = rank === 0 || xs[index] !== xs[order[rank - 1] ?? index];
    if (isNew) groups.push({ sum: 0, count: 0 });
    const group = groups.at(-1) ?? { sum: 0, count: 0 };
    [group.sum, group.count] = [group.sum + (ys[index] ?? 0), group.count + 1];
    placeOf[index] = groups.length - 1;
  });
  return { means: groups.map((group) => group.sum / group.count), counts: groups.map((group) => group.count), placeOf };
}

interface Block {
  weightedSum: number;
  weight: number;
  length: number;
}

const blockMean = (block: Block): number => block.weightedSum / block.weight;

/** The blocks with `block` pushed on, merged with the blocks before it while they would not rise (in place). */
function pushedBlock(blocks: Block[], block: Block): Block[] {
  const merged = { ...block };
  for (let last = blocks.at(-1); last !== undefined && blockMean(last) >= blockMean(merged); last = blocks.at(-1)) {
    blocks.pop();
    [merged.weightedSum, merged.weight, merged.length] = [last.weightedSum + merged.weightedSum, last.weight + merged.weight, last.length + merged.length];
  }
  blocks.push(merged);
  return blocks;
}

/** Pool-adjacent-violators: each run that falls merged into its weighted mean until the sequence never
 *  falls, as scikit-learn's `isotonic_regression` (ties merged too, which changes nothing). */
function poolAdjacentViolators(values: readonly number[], weights: readonly number[]): number[] {
  const blocks = values.reduce<Block[]>((pooled, value, i) => {
    const weight = weights[i] ?? 1;
    return pushedBlock(pooled, { weightedSum: value * weight, weight, length: 1 });
  }, []);
  return blocks.flatMap((block) => Array.from({ length: block.length }, () => blockMean(block)));
}

/** The isotonic fit at each point, in the points' own order; x and y of different lengths are #N/A. */
export function isotonicFit(xs: readonly number[], ys: readonly number[], increasing: boolean): number[] | SpreadsheetError {
  if (xs.length !== ys.length) return NA_ERROR;
  const { means, counts, placeOf } = pooledByX(xs, ys);
  const fitted = increasing ? poolAdjacentViolators(means, counts) : poolAdjacentViolators(means.toReversed(), counts.toReversed()).toReversed();
  return placeOf.map((place) => fitted[place] ?? 0);
}
