/**
 * DUNN.TEST's and CONOVER.TEST's rules: the rank-based follow-ups of a Kruskal-Wallis test, as
 * scikit-posthocs' posthoc_dunn (z over the pooled average ranks, with Glantz's tie term) and
 * posthoc_conover (t on n − k degrees of freedom, with Conover's tie correction) compute them, each
 * pair's p value adjusted over the pairs as PADJUST adjusts them when a method is named. Pure.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { normalUpperTail, studentUpperTail } from "./distribution-math";
import { midRanks, tieTerm } from "./hypothesis-tests-math";
import { adjustedPValues, type AdjustMethod } from "./padjust-math";
import { pairsOf } from "./tukey-hsd-math";
import { nearestOf, ratio } from "./exactRational";

const MIN_GROUPS = 2;
// The variance of a rank among n untied values is n(n + 1)/12.
const RANK_VARIANCE_DIVISOR = 12;
const DUNN_HEADER: CellValue[] = ["group1", "group2", "diff", "z", "pval"];
const CONOVER_HEADER: CellValue[] = ["group1", "group2", "diff", "t", "pval"];

/** The pooled ranks, split back into their groups, with n, k and the tie term Σ(t³ − t). */
interface PooledRanks {
  groups: number[][];
  n: number;
  k: number;
  ties: number;
}

function pooledRanks(samples: readonly number[][]): PooledRanks {
  const { ranks, tieSizes } = midRanks(samples.flat());
  const starts = samples.map((_, index) => samples.slice(0, index).reduce((count, group) => count + group.length, 0));
  const groups = samples.map((group, index) => ranks.slice(starts[index], (starts[index] ?? 0) + group.length));
  return { groups, n: ranks.length, k: samples.length, ties: tieTerm(tieSizes) };
}

const total = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);
const meanOf = (values: readonly number[]): number => total(values) / values.length;

/** One statistic per pair: the mean rank of group i less group j's, and what that difference is divided by. */
interface PairStatistic {
  pair: [number, number];
  diff: number;
  statistic: number;
}

/** Twice a group's rank sum, exactly: ranks are whole or half numbers. */
const doubledRankSum = (ranks: readonly number[]): bigint => ranks.reduce((sum, rank) => sum + BigInt(2 * rank), 0n);

/** R̄ᵢ − R̄ⱼ = (Sᵢnⱼ − Sⱼnᵢ) / (nᵢnⱼ) from the exact rank sums, rounded once, so that mean ranks too close to
 *  tell apart as doubles still differ. */
function meanRankDifference(first: readonly number[], second: readonly number[]): number {
  const [a, b] = [BigInt(first.length), BigInt(second.length)];
  return nearestOf(ratio(doubledRankSum(first) * b - doubledRankSum(second) * a, 2n * a * b), 0);
}

function pairStatistics(ranked: PooledRanks, scale: number): PairStatistic[] {
  return pairsOf(ranked.k).map(([i, j]) => {
    const [first = [], second = []] = [ranked.groups[i], ranked.groups[j]];
    const diff = meanRankDifference(first, second);
    return { pair: [i, j], diff, statistic: diff / Math.sqrt(scale * (1 / first.length + 1 / second.length)) };
  });
}

/** The table: a header, then each pair's groups, difference, statistic and (adjusted) p value. */
function pairTable(header: CellValue[], statistics: PairStatistic[], pValues: number[], method: AdjustMethod | null): CellValue[][] {
  const adjusted = method === null ? pValues : adjustedPValues(pValues, method);
  return [header, ...statistics.map(({ pair: [i, j], diff, statistic }, index) => [i + 1, j + 1, diff, statistic, adjusted[index] ?? 0])];
}

/** Every rank the same: each of a group's ranks equals its first. Compared, not inferred from a spread that
 *  rounding can leave above 0. */
const isConstant = (ranks: readonly number[]): boolean => ranks.every((rank) => rank === ranks[0]);

const tooFew = (samples: readonly number[][]): boolean => samples.length < MIN_GROUPS || samples.some((group) => group.length === 0);

/** DUNN.TEST: z = (R̄ᵢ − R̄ⱼ) / √((n(n + 1)/12 − Σ(t³ − t)/(12(n − 1))) · (1/nᵢ + 1/nⱼ)), two-sided
 *  normal p. Fewer than two groups, an empty group, or every value tied: #DIV/0!. */
export function dunn(samples: number[][], method: AdjustMethod | null): CellValue[][] | SpreadsheetError {
  if (tooFew(samples)) return DIV_ZERO_ERROR;
  const ranked = pooledRanks(samples);
  const { n, ties } = ranked;
  if (isConstant(ranked.groups.flat())) return DIV_ZERO_ERROR;
  const scale = (n * (n + 1)) / RANK_VARIANCE_DIVISOR - ties / (RANK_VARIANCE_DIVISOR * (n - 1));
  if (!(scale > 0)) return DIV_ZERO_ERROR;
  const statistics = pairStatistics(ranked, scale);
  return pairTable(
    DUNN_HEADER,
    statistics,
    statistics.map(({ statistic }) => 2 * normalUpperTail(Math.abs(statistic))),
    method,
  );
}

/** Conover's S²·(n − 1 − H/C)/(n − k), C being the tie correction: the ranks' spread within their groups over
 *  n − k, which it equals, summed directly so that no spread is exactly 0 rather than what cancellation leaves. */
function conoverScale({ groups, n, k }: PooledRanks): number {
  if (groups.every(isConstant)) return 0;
  const within = groups.map((group) => {
    const mean = meanOf(group);
    return total(group.map((rank) => (rank - mean) ** 2));
  });
  return total(within) / (n - k);
}

/** No rank varies within its group: each t is infinite (#NUM!) and its p 0, as scikit-posthocs answers, unless
 *  two groups share their mean rank, a pair it answers nan for (#DIV/0!). */
function withoutSpread(statistics: readonly PairStatistic[]): CellValue[][] | SpreadsheetError {
  if (statistics.some(({ diff }) => diff === 0)) return DIV_ZERO_ERROR;
  return [CONOVER_HEADER, ...statistics.map(({ pair: [i, j], diff }) => [i + 1, j + 1, diff, NUM_ERROR, 0])];
}

/** CONOVER.TEST: t = (R̄ᵢ − R̄ⱼ) / √(S² · (1/nᵢ + 1/nⱼ) · (n − 1 − H/C)/(n − k)) on n − k degrees of freedom,
 *  two-sided. Fewer than two groups, an empty group or no more values than groups: #DIV/0!. */
export function conover(samples: number[][], method: AdjustMethod | null): CellValue[][] | SpreadsheetError {
  if (tooFew(samples)) return DIV_ZERO_ERROR;
  const ranked = pooledRanks(samples);
  if (ranked.n <= ranked.k) return DIV_ZERO_ERROR;
  if (isConstant(ranked.groups.flat())) return DIV_ZERO_ERROR;
  const scale = conoverScale(ranked);
  const statistics = pairStatistics(ranked, scale);
  if (scale === 0) return withoutSpread(statistics);
  return pairTable(
    CONOVER_HEADER,
    statistics,
    statistics.map(({ statistic }) => 2 * studentUpperTail(Math.abs(statistic), ranked.n - ranked.k)),
    method,
  );
}
