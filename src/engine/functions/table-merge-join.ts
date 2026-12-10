/**
 * MERGE with all of pandas' `merge` options: the key joins of table-merge-math.ts, the cross join, the
 * indicator column and validate. A cross join is an inner join on no key, every row having the same
 * empty key, as pandas builds it on a constant key.
 */

import { fitsInSheet } from "../cellArray";
import { NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray } from "../types";
import { pairCount } from "./table-merge-count";
import { withIndicator } from "./table-merge-indicator";
import { isJoinHow, joinedPairs, joinedTable, type JoinHow, type MergeSide, type Pair, type Suffixes } from "./table-merge-math";
import { isValidMerge, type MergeValidation } from "./table-merge-validate";

/** MERGE's how: pandas' key joins and its cross join. */
export type MergeHow = JoinHow | "cross";

export const isMergeHow = (name: string): name is MergeHow => name === "cross" || isJoinHow(name);

export interface MergeOptions {
  how: MergeHow;
  suffixes: Suffixes;
  /** The indicator column's name, or null for none. */
  indicator: string | null;
  validate: MergeValidation;
}

/** Whether the sides' keys suit `how`: as many on each side, none for a cross join (pandas refuses
 *  keys with it), at least one otherwise. */
const keysSuit = (left: MergeSide, right: MergeSide, how: MergeHow): boolean =>
  left.keys.length === right.keys.length && (how === "cross") === (left.keys.length === 0);

/** The joined table of `pairs`, with the indicator column when one is asked for. */
function joinedWith(left: MergeSide, right: MergeSide, pairs: readonly Pair[], { suffixes, indicator }: MergeOptions): CellArray | SpreadsheetError {
  const table = joinedTable(left, right, pairs, suffixes);
  if (indicator === null || !Array.isArray(table)) return table;
  return withIndicator(table, pairs, indicator, [...left.header, ...right.header]);
}

/** pandas `merge` with `options`: #VALUE! where pandas raises; #NUM! for a join past the sheet, its
 *  rows counted before any is built. */
export function mergedTable(left: MergeSide, right: MergeSide, options: MergeOptions): CellArray | SpreadsheetError {
  if (!keysSuit(left, right, options.how) || !isValidMerge(left, right, options.validate)) return VALUE_ERROR;
  const how = options.how === "cross" ? "inner" : options.how;
  const header = joinedWith(left, right, [], options);
  if (!Array.isArray(header)) return header;
  if (!fitsInSheet(pairCount(left, right, how) + 1, header[0]?.length ?? 0)) return NUM_ERROR;
  return joinedWith(left, right, joinedPairs(left, right, how), options);
}
