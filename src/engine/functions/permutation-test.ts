/**
 * PERMUTATION.TEST: not an Excel or Google Sheets function; scipy.stats.permutation_test for two independent
 * samples with any statistic, a LAMBDA of two arrays included. Ranges are read as T.TEST reads them; the rules
 * live in permutation-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { mean } from "./analysis-math";
import { readRanges } from "./hypothesis-tests";
import { pairAggregatorFor } from "./let-lambda";
import { choose, exactDistribution, permutationPValue, randomDistribution, type Alternative, type PairStatistic } from "./permutation-math";
import { uniformStream } from "./random-math";
import { rangeNumbers } from "./statistical";
import { allRead, isLeftOut, optionalNumberArg } from "./table-args";
import { wordArg } from "./wordArg";

// scipy's n_resamples default; each split calls the statistic once, a LAMBDA included, so a calculation stays bounded.
const DEFAULT_RESAMPLES = 9999;
const MAX_RESAMPLES = 50000;
const DEFAULT_SEED = 0;
const MAX_SEED = 2 ** 32 - 1;
// scipy refuses a sample of fewer than two observations.
const MIN_SAMPLE = 2;
const ALTERNATIVES: readonly Alternative[] = ["two-sided", "less", "greater"];
const [STATISTIC_INDEX, ALTERNATIVE_INDEX, RESAMPLES_INDEX, SEED_INDEX] = [2, 3, 4, 5];

/** scipy's usual example statistic: the difference of the means, as AVERAGE takes them near the largest number. */
const meanDifference: PairStatistic = (first, second) => {
  const difference = mean(first) - mean(second);
  return Number.isFinite(difference) ? difference : NUM_ERROR;
};

const column = (values: readonly number[]): CellValue[][] => values.map((value) => [value]);

/** The statistic argument as a rule over two samples, or the difference of means when it is left out. */
function statisticArg(args: string[], context: FunctionContext): PairStatistic | SpreadsheetError {
  if (isLeftOut(args, STATISTIC_INDEX)) return meanDifference;
  const aggregate = pairAggregatorFor(requiredArg(context, args, STATISTIC_INDEX), context);
  if (isSpreadsheetErrorValue(aggregate)) return aggregate;
  return (first, second) => {
    const answer = aggregate(column(first), column(second));
    if (isSpreadsheetErrorValue(answer)) return answer;
    return typeof answer === "number" && Number.isFinite(answer) ? answer : VALUE_ERROR;
  };
}

interface PermutationSettings {
  alternative: Alternative;
  resamples: number;
  seed: number;
}

/** The alternative, and resamples and seed truncated within their ranges; #NUM! outside them. */
function permutationSettings(args: string[], context: FunctionContext): PermutationSettings | SpreadsheetError {
  const alternative = wordArg(args, context, ALTERNATIVE_INDEX, ALTERNATIVES, "two-sided");
  if (isSpreadsheetErrorValue(alternative)) return alternative;
  const numbers = allRead([optionalNumberArg(args, context, RESAMPLES_INDEX, DEFAULT_RESAMPLES), optionalNumberArg(args, context, SEED_INDEX, DEFAULT_SEED)]);
  if (isSpreadsheetErrorValue(numbers)) return numbers;
  const [resamples = DEFAULT_RESAMPLES, seed = DEFAULT_SEED] = numbers.map(Math.trunc);
  return resamples >= 1 && resamples <= MAX_RESAMPLES && seed >= 0 && seed <= MAX_SEED ? { alternative, resamples, seed } : NUM_ERROR;
}

/** The null distribution: every split when there are at most `resamples` of them (exact), else random ones. */
function nullOf(
  first: number[],
  second: number[],
  statistic: PairStatistic,
  settings: PermutationSettings,
): { values: number[]; exact: boolean } | SpreadsheetError {
  const pooled = [...first, ...second];
  const splits = choose(pooled.length, first.length, settings.resamples);
  const exact = splits <= settings.resamples;
  const values = exact
    ? exactDistribution(pooled, first.length, splits, statistic)
    : randomDistribution(pooled, first.length, settings.resamples, uniformStream(settings.seed), statistic);
  return isSpreadsheetErrorValue(values) ? values : { values, exact };
}

// PERMUTATION.TEST(range1, range2, [statistic], [alternative], [resamples], [seed]): statistic and pvalue.
const permutationHandler: FunctionHandler = (args, context) => {
  const ranges = readRanges(args, context, 2);
  if (!Array.isArray(ranges)) return ranges;
  const [first, second] = ranges.map(rangeNumbers);
  if (first === undefined || second === undefined || first.length < MIN_SAMPLE || second.length < MIN_SAMPLE) return DIV_ZERO_ERROR;
  const statistic = statisticArg(args, context);
  if (isSpreadsheetErrorValue(statistic)) return statistic;
  const settings = permutationSettings(args, context);
  if (isSpreadsheetErrorValue(settings)) return settings;
  const observed = statistic(first, second);
  if (isSpreadsheetErrorValue(observed)) return observed;
  const distribution = nullOf(first, second, statistic, settings);
  if (isSpreadsheetErrorValue(distribution)) return distribution;
  return [
    ["statistic", observed],
    ["pvalue", permutationPValue(distribution.values, observed, settings.alternative, distribution.exact)],
  ];
};

functionRegistry.register({
  name: "PERMUTATION.TEST",
  handler: permutationHandler,
  minArgs: 2,
  maxArgs: 6,
  spills: true,
  category: "Statistical",
  description:
    'The permutation test of two independent samples, as scipy.stats.permutation_test: statistic (a LAMBDA of the two groups, default the difference of their means) and pvalue spill down. Exact over every split of the pooled numbers when there are at most resamples (default 9999, at most 50000) of them, else over that many random splits from seed (default 0) with scipy\'s +1 adjustment; alternative "two-sided" (default), "less" or "greater" (not an Excel function)',
  examples: ["PERMUTATION.TEST(A2:A15, B2:B15)", 'PERMUTATION.TEST(A2:A15, B2:B15, LAMBDA(a, b, MEDIAN(a)-MEDIAN(b)), "greater", 20000, 7)'],
});
