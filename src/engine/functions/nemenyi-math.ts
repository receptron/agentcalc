/**
 * NEMENYI.TEST's rule: the Nemenyi test of every pair of treatments after a Friedman test, as
 * scikit-posthocs' posthoc_nemenyi_friedman computes it: the values ranked within each block, each
 * treatment's mean rank, and the p value from the studentized range distribution with infinitely
 * many degrees of freedom. Pure.
 */

import { DIV_ZERO_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { midRanks } from "./hypothesis-tests-math";
import { rangeUpperTail } from "./studentized-range-math";
import { pairsOf } from "./tukey-hsd-math";

const MIN_TREATMENTS = 2;
const MIN_BLOCKS = 1;
// The variance of a difference of two mean ranks among k treatments over n blocks is k(k + 1)/(6n).
const MEAN_RANK_VARIANCE_DIVISOR = 6;
const NEMENYI_HEADER: CellValue[] = ["group1", "group2", "diff", "q", "pval"];

/** Each treatment's mean rank, the values ranked within each block with ties sharing their average rank. */
function meanRanks(blocks: readonly number[][], k: number): number[] {
  const ranked = blocks.map((block) => midRanks(block).ranks);
  return Array.from({ length: k }, (_, treatment) => ranked.reduce((sum, ranks) => sum + (ranks[treatment] ?? 0), 0) / blocks.length);
}

/** NEMENYI.TEST: a header, then one row per pair of treatments: the mean rank of i less j's, q =
 *  √2·|diff| / √(k(k + 1)/(6n)), the studentized range statistic, and its upper tail. Fewer than two
 *  treatments or no block: #DIV/0!. One block is answered, as scikit-posthocs answers it. */
export function nemenyi(blocks: number[][]): CellValue[][] | SpreadsheetError {
  const [n, k] = [blocks.length, blocks[0]?.length ?? 0];
  if (k < MIN_TREATMENTS || n < MIN_BLOCKS) return DIV_ZERO_ERROR;
  const means = meanRanks(blocks, k);
  const spread = Math.sqrt((k * (k + 1)) / (MEAN_RANK_VARIANCE_DIVISOR * n));
  const rows = pairsOf(k).map(([i, j]): CellValue[] => {
    const diff = (means[i] ?? 0) - (means[j] ?? 0);
    const q = (Math.SQRT2 * Math.abs(diff)) / spread;
    return [i + 1, j + 1, diff, q, rangeUpperTail(q, k)];
  });
  return [NEMENYI_HEADER, ...rows];
}
