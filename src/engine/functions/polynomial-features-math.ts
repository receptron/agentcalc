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

/** A column's product as its name grows: the finished terms, then the last feature and its power so far. */
interface NamedTerm {
  head: string;
  last: number;
  power: number;
}

/** `x{i}^{power}` (`x{i}` for a first power) after the finished terms, joined by spaces. */
const termName = ({ head, last, power }: NamedTerm): string => {
  const lastTerm = power === 1 ? `x${last}` : `x${last}^${power}`;
  return head === "" ? lastTerm : `${head} ${lastTerm}`;
};

/** A term times one more feature, which is never below its last: that feature's power up, or a new term. */
const timesFeature = (term: NamedTerm, feature: number): NamedTerm =>
  feature === term.last ? { ...term, power: term.power + 1 } : { head: termName(term), last: feature, power: 1 };

/** The next degree's terms in scikit-learn's order: each term times every feature from its last (past it
 *  when interaction_only) up, as `combinations_w_r` and `combinations` list them. */
const nextDegree = (terms: readonly NamedTerm[], features: number, interactionOnly: boolean): NamedTerm[] =>
  terms.flatMap((term) => {
    const from = interactionOnly ? term.last + 1 : term.last;
    return Array.from({ length: Math.max(features - from, 0) }, (_at, at) => timesFeature(term, from + at));
  });

/** The header scikit-learn's `get_feature_names_out` gives, column by column: "1" for the bias, then each
 *  degree's products, built degree by degree so a long name is never rebuilt from its features. */
export function polynomialNames(features: number, { degree, interactionOnly, includeBias }: PolynomialOptions): string[] {
  const firstDegree = Array.from({ length: degree > 0 ? features : 0 }, (_at, feature): NamedTerm => ({ head: "", last: feature, power: 1 }));
  const blocks: NamedTerm[][] = [firstDegree];
  Array.from({ length: Math.max(degree - 1, 0) }).forEach(() => blocks.push(nextDegree(blocks[blocks.length - 1] ?? [], features, interactionOnly)));
  const names = blocks.flatMap((block) => block.map(termName));
  return includeBias ? ["1", ...names] : names;
}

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
