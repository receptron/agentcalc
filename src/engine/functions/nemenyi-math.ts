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
import { nearestOf, nearestRootOf, ratio } from "./exactRational";

const MIN_TREATMENTS = 2;
const MIN_BLOCKS = 1;
// The variance of a difference of two mean ranks among k treatments over n blocks is k(k + 1)/(6n).
const MEAN_RANK_VARIANCE_DIVISOR = 6;
// q² = 2·(gap/2n)²·6n/(k(k + 1)) = (2·6/4)·gap²/(n·k(k + 1)).
const QUARTER_OF_DIVISOR_TWICE = BigInt((2 * MEAN_RANK_VARIANCE_DIVISOR) / 4);
const NEMENYI_HEADER: CellValue[] = ["group1", "group2", "diff", "q", "pval"];

/** Twice each treatment's rank sum, exactly (ranks are whole or half numbers), the values ranked within each
 *  block with ties sharing their average rank. */
function doubledRankSums(blocks: readonly number[][], k: number): bigint[] {
  const ranked = blocks.map((block) => midRanks(block).ranks);
  return Array.from({ length: k }, (_, treatment) => ranked.reduce((sum, ranks) => sum + BigInt(2 * (ranks[treatment] ?? 0)), 0n));
}

/** NEMENYI.TEST: a header, then one row per pair of treatments: the mean rank of i less j's, q =
 *  √2·|diff| / √(k(k + 1)/(6n)), the studentized range statistic, and its upper tail. Fewer than two
 *  treatments or no block: #DIV/0!. One block is answered, as scikit-posthocs answers it. */
export function nemenyi(blocks: number[][]): CellValue[][] | SpreadsheetError {
  const [n, k] = [blocks.length, blocks[0]?.length ?? 0];
  if (k < MIN_TREATMENTS || n < MIN_BLOCKS) return DIV_ZERO_ERROR;
  const sums = doubledRankSums(blocks, k);
  const rows = pairsOf(k).map(([i, j]): CellValue[] => {
    const gap = (sums[i] ?? 0n) - (sums[j] ?? 0n);
    const q = nearestRootOf(ratio(QUARTER_OF_DIVISOR_TWICE * gap * gap, BigInt(n) * BigInt(k) * BigInt(k + 1)), 0);
    return [i + 1, j + 1, nearestOf(ratio(gap, 2n * BigInt(n)), 0), q, rangeUpperTail(q, k)];
  });
  return [NEMENYI_HEADER, ...rows];
}
