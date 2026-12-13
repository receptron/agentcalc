/**
 * DUNN.TEST's and CONOVER.TEST's rules: the rank-based follow-ups of a Kruskal-Wallis test, as
 * scikit-posthocs' posthoc_dunn (z over the pooled average ranks, with Glantz's tie term) and
 * posthoc_conover (t on n − k degrees of freedom, with Conover's tie correction) compute them, each
 * pair's p value adjusted over the pairs as PADJUST adjusts them when a method is named. Pure.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { normalUpperTail, studentUpperTail } from "./distribution-math";
import { midRanks } from "./hypothesis-tests-math";
import { adjustedPValues, type AdjustMethod } from "./padjust-math";
import { pairsOf } from "./tukey-hsd-math";
import { nearestOf, nearestRootOf, over, plus, ratio, times, type Rational } from "./exactRational";

const MIN_GROUPS = 2;
// The variance of a rank among n untied values is n(n + 1)/12.
const RANK_VARIANCE_DIVISOR = 12;
const DUNN_HEADER: CellValue[] = ["group1", "group2", "diff", "z", "pval"];
const CONOVER_HEADER: CellValue[] = ["group1", "group2", "diff", "t", "pval"];

/** The pooled ranks, split back into their groups, with n, k and the tie term Σ(t³ − t), exactly. */
interface PooledRanks {
  groups: number[][];
  n: number;
  k: number;
  ties: bigint;
}

function pooledRanks(samples: readonly number[][]): PooledRanks {
  const { ranks, tieSizes } = midRanks(samples.flat());
  const starts = samples.map((_, index) => samples.slice(0, index).reduce((count, group) => count + group.length, 0));
  const groups = samples.map((group, index) => ranks.slice(starts[index], (starts[index] ?? 0) + group.length));
  const ties = tieSizes.reduce((sum, size) => sum + BigInt(size) ** 3n - BigInt(size), 0n);
  return { groups, n: ranks.length, k: samples.length, ties };
}

/** Twice each rank, a whole number: ranks are whole or half numbers. */
const doubled = (ranks: readonly number[]): bigint[] => ranks.map((rank) => BigInt(2 * rank));
const sumOf = (values: readonly bigint[]): bigint => values.reduce((sum, value) => sum + value, 0n);
const whole = (value: number | bigint): Rational => ratio(BigInt(value), 1n);

/** R̄ᵢ − R̄ⱼ = (Sᵢnⱼ − Sⱼnᵢ) / (2nᵢnⱼ) from the exact doubled rank sums. */
function meanRankDifference(first: readonly number[], second: readonly number[]): Rational {
  const [a, b] = [BigInt(first.length), BigInt(second.length)];
  return ratio(sumOf(doubled(first)) * b - sumOf(doubled(second)) * a, 2n * a * b);
}

/** One statistic per pair: the mean rank of group i less group j's, and that difference over its error. */
interface PairStatistic {
  pair: [number, number];
  diff: number;
  statistic: number;
  /** Whether the two mean ranks are exactly equal. */
  level: boolean;
}

/** diff / √(scale · (1/nᵢ + 1/nⱼ)), as the double nearest its exact value. */
function pairStatistic(difference: Rational, scale: Rational, sizes: [number, number]): number {
  const [a, b] = sizes.map(BigInt);
  const squared = over(times(difference, difference), times(scale, ratio((a ?? 1n) + (b ?? 1n), (a ?? 1n) * (b ?? 1n))));
  const size = nearestRootOf(squared, 0);
  return difference.numerator < 0n ? -size : size;
}

function pairStatistics(ranked: PooledRanks, scale: Rational): PairStatistic[] {
  return pairsOf(ranked.k).map(([i, j]) => {
    const [first = [], second = []] = [ranked.groups[i], ranked.groups[j]];
    const difference = meanRankDifference(first, second);
    const statistic = scale.numerator > 0n ? pairStatistic(difference, scale, [first.length, second.length]) : 0;
    return { pair: [i, j], diff: nearestOf(difference, 0), statistic, level: difference.numerator === 0n };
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
  const divisor = BigInt(RANK_VARIANCE_DIVISOR);
  const scale = plus(ratio(BigInt(n) * BigInt(n + 1), divisor), ratio(-ties, divisor * BigInt(n - 1)));
  if (!(scale.numerator > 0n)) return DIV_ZERO_ERROR;
  const statistics = pairStatistics(ranked, scale);
  return pairTable(
    DUNN_HEADER,
    statistics,
    statistics.map(({ statistic }) => 2 * normalUpperTail(Math.abs(statistic))),
    method,
  );
}

/** A group's spread of ranks about their mean, Σ(r − r̄)² = (nΣ(2r)² − (Σ2r)²) / (4n), exactly. */
function withinSpread(group: readonly number[]): Rational {
  const twice = doubled(group);
  const count = BigInt(group.length);
  return ratio(count * sumOf(twice.map((rank) => rank * rank)) - sumOf(twice) ** 2n, 4n * count);
}

/** Conover's S²·(n − 1 − H/C)/(n − k), C being the tie correction: the ranks' spread within their groups over
 *  n − k, which it equals, exactly, so that no spread is exactly 0 and the sum is not left to its order. */
const conoverScale = ({ groups, n, k }: PooledRanks): Rational => over(groups.map(withinSpread).reduce(plus, whole(0)), whole(n - k));

/** No rank varies within its group: each t is infinite (#NUM!) and its p 0, as scikit-posthocs answers, unless
 *  two groups share their mean rank, a pair it answers nan for (#DIV/0!). */
function withoutSpread(statistics: readonly PairStatistic[]): CellValue[][] | SpreadsheetError {
  if (statistics.some(({ level }) => level)) return DIV_ZERO_ERROR;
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
  if (scale.numerator === 0n) return withoutSpread(statistics);
  return pairTable(
    CONOVER_HEADER,
    statistics,
    statistics.map(({ statistic }) => 2 * studentUpperTail(Math.abs(statistic), ranked.n - ranked.k)),
    method,
  );
}
