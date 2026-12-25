/**
 * COHEN.D, HEDGES.G and BOOTSTRAP.CI: not Excel or Google Sheets functions. The effect sizes are
 * pingouin's compute_effsize, the interval scipy.stats.bootstrap's for one sample. Ranges are read
 * as T.TEST reads them; the rules live in effect-sizes-math.ts and bootstrap-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { pairedSides, readSides, valuesOf } from "./pairSides";
import { bootstrapDistribution, bootstrapInterval, type IntervalMethod, type Statistic } from "./bootstrap-math";
import { cohenD, hedgesG } from "./effect-sizes-math";
import { wordArg } from "./wordArg";
import { readRanges } from "./hypothesis-tests";
import { aggregatorFor } from "./let-lambda";
import { uniformStream } from "./random-math";
import { rangeNumbers } from "./statistical";
import { allRead, booleanArg, optionalNumberArg } from "./table-args";

const PAIRED_INDEX = 2;
// scipy.stats.bootstrap's confidence_level and n_resamples.
const DEFAULT_CONFIDENCE = 0.95;
const DEFAULT_RESAMPLES = 9999;
// Each resample calls the statistic once, a LAMBDA included, so a calculation stays bounded.
const MAX_RESAMPLES = 50000;
const DEFAULT_SEED = 0;
const MAX_SEED = 2 ** 32 - 1;
const MIN_SAMPLE = 2;
const METHODS: readonly IntervalMethod[] = ["bca", "percentile", "basic"];
const [CONFIDENCE_INDEX, RESAMPLES_INDEX, SEED_INDEX, METHOD_INDEX] = [2, 3, 4, 5];

/** The two groups, paired by row (the rows where both hold a number) or each on its own. */
function twoGroups(args: string[], context: FunctionContext): { first: number[]; second: number[]; paired: boolean } | SpreadsheetError {
  const sides = readSides(args, context, 2);
  if (isSpreadsheetErrorValue(sides)) return sides;
  const paired = booleanArg(args, context, PAIRED_INDEX);
  if (isSpreadsheetErrorValue(paired)) return paired;
  const [first = [], second = []] = sides;
  if (!paired) return { first: rangeNumbers(valuesOf(first)), second: rangeNumbers(valuesOf(second)), paired };
  const pairs = pairedSides(first, second);
  return "ys" in pairs ? { first: pairs.ys, second: pairs.xs, paired } : pairs;
}

const effectSize =
  (rule: (first: number[], second: number[], paired: boolean) => number | SpreadsheetError): FunctionHandler =>
  (args, context) => {
    const groups = twoGroups(args, context);
    return isSpreadsheetErrorValue(groups) ? groups : rule(groups.first, groups.second, groups.paired);
  };

/** The statistic argument as a rule over a sample: a number it answers, its error, or #VALUE! for anything else. */
function statisticArg(args: string[], context: FunctionContext): Statistic | SpreadsheetError {
  const aggregate = aggregatorFor(requiredArg(context, args, 1), context);
  if (isSpreadsheetErrorValue(aggregate)) return aggregate;
  return (sample) => {
    const answer: CellValue = aggregate(sample.map((value) => [value]));
    if (isSpreadsheetErrorValue(answer)) return answer;
    return typeof answer === "number" && Number.isFinite(answer) ? answer : VALUE_ERROR;
  };
}

interface BootstrapSettings {
  confidence: number;
  resamples: number;
  seed: number;
  method: IntervalMethod;
}

const within = (value: number, low: number, high: number): boolean => value >= low && value <= high;

/** confidence strictly between 0 and 1; resamples and seed truncated, within their ranges; else #NUM!. */
function bootstrapSettings(args: string[], context: FunctionContext): BootstrapSettings | SpreadsheetError {
  const numbers = allRead([
    optionalNumberArg(args, context, CONFIDENCE_INDEX, DEFAULT_CONFIDENCE),
    optionalNumberArg(args, context, RESAMPLES_INDEX, DEFAULT_RESAMPLES),
    optionalNumberArg(args, context, SEED_INDEX, DEFAULT_SEED),
  ]);
  if (isSpreadsheetErrorValue(numbers)) return numbers;
  const method = wordArg(args, context, METHOD_INDEX, METHODS, "bca");
  if (isSpreadsheetErrorValue(method)) return method;
  const [confidence = DEFAULT_CONFIDENCE, resamples = DEFAULT_RESAMPLES, seed = DEFAULT_SEED] = numbers.map((value, index) =>
    index === 0 ? value : Math.trunc(value),
  );
  const valid = confidence > 0 && confidence < 1 && within(resamples, 1, MAX_RESAMPLES) && within(seed, 0, MAX_SEED);
  return valid ? { confidence, resamples, seed, method } : NUM_ERROR;
}

// BOOTSTRAP.CI(range, statistic, [confidence], [resamples], [seed], [method]): one row, lower and upper.
const bootstrapHandler: FunctionHandler = (args, context) => {
  const ranges = readRanges(args, context, 1);
  if (!Array.isArray(ranges)) return ranges;
  const statistic = statisticArg(args, context);
  if (isSpreadsheetErrorValue(statistic)) return statistic;
  const settings = bootstrapSettings(args, context);
  if (isSpreadsheetErrorValue(settings)) return settings;
  const data = rangeNumbers(ranges[0] ?? []);
  if (data.length < MIN_SAMPLE) return DIV_ZERO_ERROR;
  const estimate = statistic(data);
  if (isSpreadsheetErrorValue(estimate)) return estimate;
  const distribution = bootstrapDistribution(data, settings.resamples, uniformStream(settings.seed), statistic);
  if (isSpreadsheetErrorValue(distribution)) return distribution;
  const interval = bootstrapInterval({ data, estimate, distribution, statistic }, settings.confidence, settings.method);
  return isSpreadsheetErrorValue(interval) ? interval : [interval];
};

const EFFECT_SIZE_FUNCTIONS = [
  {
    name: "COHEN.D",
    handler: effectSize(cohenD),
    minArgs: 2,
    maxArgs: 3,
    description: "Returns Cohen's d of two groups, over their pooled standard deviation (or, paired, the root of their variances' average), as pingouin",
    examples: ["COHEN.D(A2:A20, B2:B20)", "COHEN.D(A2:A20, B2:B20, TRUE)"],
  },
  {
    name: "HEDGES.G",
    handler: effectSize(hedgesG),
    minArgs: 2,
    maxArgs: 3,
    description: "Returns Hedges' g of two groups: Cohen's d with pingouin's small-sample correction",
    examples: ["HEDGES.G(A2:A20, B2:B20)"],
  },
  {
    name: "BOOTSTRAP.CI",
    handler: bootstrapHandler,
    minArgs: 2,
    maxArgs: 6,
    spills: true,
    description: "Spills the lower and upper bootstrap confidence limits of a statistic of a sample, as scipy.stats.bootstrap (BCa by default), from a seed",
    examples: ["BOOTSTRAP.CI(A2:A50, AVERAGE)", 'BOOTSTRAP.CI(A2:A50, MEDIAN, 0.9, 2000, 7, "percentile")'],
  },
];

EFFECT_SIZE_FUNCTIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
