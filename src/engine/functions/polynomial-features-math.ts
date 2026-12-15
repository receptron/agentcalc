/**
 * POLYFEATURES' rules, as scikit-learn 1.10.0's `PolynomialFeatures(degree, interaction_only, include_bias)`:
 * the columns in its order (the bias, then each degree's combinations of features, with repeats unless
 * interaction_only), each named as `get_feature_names_out` names it, and each row's products built as its
 * dense `transform` builds them, a degree's block from the previous one's times one feature.
 */

import { fitsInSheet, MAX_TABLE_COLUMNS } from "../cellArray";
import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

export interface PolynomialOptions {
  degree: number;
  interactionOnly: boolean;
  includeBias: boolean;
}

/**
 * The options as POLYFEATURES takes them for `features` columns and `height` rows below a header: a degree
 * that is no whole number from 0 up, degree 0 without the bias (scikit-learn raises on both), or more
 * columns or cells than a sheet holds, is #NUM!. With interaction_only, degrees past the feature count add
 * no column, so the degree is cut to it.
 */
export function polynomialSettings(options: PolynomialOptions, features: number, height: number): PolynomialOptions | SpreadsheetError {
  const { degree, interactionOnly, includeBias } = options;
  if (!Number.isInteger(degree) || degree < 0 || (degree === 0 && !includeBias)) return NUM_ERROR;
  if (!interactionOnly && degree > MAX_TABLE_COLUMNS) return NUM_ERROR;
  const settings = { ...options, degree: interactionOnly ? Math.min(degree, features) : degree };
  return fitsInSheet(height + 1, polynomialWidth(features, settings)) ? settings : NUM_ERROR;
}

/** The features of each output column, a feature repeated once per power, in scikit-learn's order. */
type Combination = readonly number[];

/** The combinations of `size` features from `from` up, ascending, with repeats unless interaction_only. */
function combinationsFrom(features: number, size: number, from: number, interactionOnly: boolean): Combination[] {
  if (size === 0) return [[]];
  return Array.from({ length: Math.max(features - from, 0) }, (_at, at) => from + at).flatMap((first) =>
    combinationsFrom(features, size - 1, interactionOnly ? first + 1 : first, interactionOnly).map((rest) => [first, ...rest]),
  );
}

/** C(n, k), stopping once it passes `limit`, as a count of columns need be known no further. */
function boundedBinomial(n: number, k: number, limit: number): number {
  const steps = Array.from({ length: Math.min(k, n - k) }, (_at, at) => at);
  return steps.reduce((count, at) => (count > limit ? count : (count * (n - at)) / (at + 1)), k > n ? 0 : 1);
}

/** How many columns scikit-learn answers, or a number past MAX_TABLE_COLUMNS once there are more. */
export function polynomialWidth(features: number, { degree, interactionOnly, includeBias }: PolynomialOptions): number {
  const bias = includeBias ? 1 : 0;
  const degrees = Array.from({ length: degree }, (_at, at) => at + 1);
  return degrees.reduce((width, size) => {
    if (width > MAX_TABLE_COLUMNS) return width;
    const pool = interactionOnly ? features : features + size - 1;
    return width + boundedBinomial(pool, size, MAX_TABLE_COLUMNS);
  }, bias);
}

/** The output columns' feature combinations: the bias's empty one first, then degree by degree. */
function polynomialCombinations(features: number, { degree, interactionOnly, includeBias }: PolynomialOptions): Combination[] {
  const degrees = Array.from({ length: degree }, (_at, at) => at + 1);
  const terms = degrees.flatMap((size) => combinationsFrom(features, size, 0, interactionOnly));
  return includeBias ? [[], ...terms] : terms;
}

/** A combination's name: `x{i}^{power}` (`x{i}` for a first power) joined by spaces, the bias "1". */
function combinationName(combination: Combination): string {
  if (combination.length === 0) return "1";
  const powers = new Map<number, number>();
  combination.forEach((feature) => powers.set(feature, (powers.get(feature) ?? 0) + 1));
  return [...powers].map(([feature, power]) => (power === 1 ? `x${feature}` : `x${feature}^${power}`)).join(" ");
}

/** The header scikit-learn's `get_feature_names_out` gives, column by column. */
export const polynomialNames = (features: number, options: PolynomialOptions): string[] => polynomialCombinations(features, options).map(combinationName);

/** Where each feature's run of terms starts in the previous degree's block, and where the block ends. */
interface Block {
  starts: number[];
  end: number;
}

/** One degree's block of terms appended to `out`: per feature, the previous block's terms from that
 *  feature's start (past its own terms when interaction_only) times the feature, stopping at an empty run. */
function nextBlock(out: number[], row: readonly number[], block: Block, interactionOnly: boolean): Block {
  const starts: number[] = [];
  const stopped = { at: false };
  row.forEach((value, feature) => {
    if (stopped.at) return;
    const start = (interactionOnly ? block.starts[feature + 1] : block.starts[feature]) ?? block.end;
    starts.push(out.length);
    if (block.end <= start) {
      stopped.at = true;
      return;
    }
    out.slice(start, block.end).forEach((term) => out.push(term * value));
  });
  return { starts, end: out.length };
}

/** One row's features: 1 for the bias, the row itself, then each higher degree's products. */
export function polynomialRow(row: readonly number[], { degree, interactionOnly, includeBias }: PolynomialOptions): number[] {
  const out: number[] = includeBias ? [1] : [];
  if (degree === 0) return out;
  const firstStart = out.length;
  out.push(...row);
  const first: Block = { starts: row.map((_value, feature) => firstStart + feature), end: out.length };
  Array.from({ length: degree - 1 }).reduce<Block>((block) => nextBlock(out, row, block, interactionOnly), first);
  return out;
}
