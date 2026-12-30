/**
 * The remaining descriptive statistics: TRIMMEAN, AVEDEV, DEVSQ, SKEW.P, PERCENTILE.EXC,
 * QUARTILE.EXC, PERCENTRANK.EXC, RANK.AVG, PROB, COUNTBLANK, AVERAGEA, MAXA, MINA, and the rank
 * correlations SPEARMAN and KENDALL. The rules live in descriptive-math.ts.
 */

import { blankAwareRangeReader, functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { blankCount } from "../sparseCells";
import { aFamilyNumbers, type ArrayTextReading, type ValueSource } from "../aFamilyReading";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { computeSnappedAverage } from "./statistical-math";
import {
  worksheetPopulationStdev,
  worksheetPopulationVariance,
  worksheetSampleStdev,
  worksheetSampleVariance,
  worksheetSquaredDeviations,
} from "./worksheet-spread-math";
import { collectArgumentValues, collectNumbersOrError, overNumbers, type ArgumentValue } from "./statistical";
import { pairedHandler, pairsFrom, rankedHandler, rankingHandler, scalarArg } from "./statistical-analysis";
import { allRead } from "./table-args";
import { handsDecidingOperands, readerArgument, writtenInPlace } from "./chosenArgument";
import { enterReadAheadArgument, leaveReadAheadArgument } from "../readAheadValues";
import { inReadOrder, readsTableFirst } from "./tableReadOrder";
import { oversizedCells } from "./pairSides";
import {
  averageDeviation,
  averageRank,
  kendall,
  percentileExclusive,
  percentRankExclusive,
  populationSkewness,
  probability,
  quartileExclusive,
  spearman,
  trimmedMean,
} from "./descriptive-math";

const MAX_AGGREGATE_ARGS = 255;
const DEFAULT_SIGNIFICANCE = 3;

/** x, then significance, both before the numbers when they are a reference. */
const percentRankExclusiveHandler: FunctionHandler = (args, context) => {
  const data = requiredArg(context, args, 0);
  const read = inReadOrder(
    readsTableFirst(data),
    () => collectNumbersOrError([data], context),
    () => allRead([scalarArg(args, context, 1), args.length > 2 ? scalarArg(args, context, 2) : DEFAULT_SIGNIFICANCE]),
  );
  if (isSpreadsheetErrorValue(read)) return read;
  const [values, [x = 0, significance = DEFAULT_SIGNIFICANCE]] = read;
  return percentRankExclusive(values, x, significance);
};

const averageRankHandler = rankingHandler(averageRank);

/** PROB(x_range, prob_range, lower, [upper]): the pairs, then the bounds; without an upper bound,
 *  the probability of exactly `lower`. */
const probabilityHandler: FunctionHandler = (args, context) => {
  const pairs = pairsFrom(args, context);
  if (!("ys" in pairs)) return pairs;
  const lower = scalarArg(args, context, 2);
  if (typeof lower !== "number") return lower;
  const upper = args.length > 3 ? scalarArg(args, context, 3) : lower;
  return typeof upper === "number" ? probability(pairs, lower, upper) : upper;
};

/** COUNTBLANK: the cells of a range that hold nothing, a formula that answered "" included. The blank
 *  cells of a range reaching past the sheet are counted without being listed. */
function blanksIn(written: string, context: FunctionContext): number {
  const range = writtenInPlace(written, context);
  const sparse = context.getSparseRangeValues?.(range);
  return sparse ? blankCount(sparse) : blankAwareRangeReader(context)(range).filter((value) => value === "").length;
}

/** `blanksIn` of a choice whose decision may hand its tables on, read in that choice's scope (readAheadValues.ts). */
function choiceBlanksIn(written: string, context: FunctionContext): number {
  enterReadAheadArgument(context.currentCell, written);
  try {
    return blanksIn(written, context);
  } finally {
    leaveReadAheadArgument();
  }
}

const countBlankHandler: FunctionHandler = (args, context) => {
  const written = readerArgument(requiredArg(context, args, 0));
  return handsDecidingOperands(written) ? choiceBlanksIn(written, context) : blanksIn(written, context);
};

const sourceOf = ({ isScalar, fromArrayConstant }: ArgumentValue): ValueSource => {
  if (isScalar) return "written";
  return fromArrayConstant === true ? "arrayConstant" : "reference";
};

/** The formulas among a range's cells that answered "", each a 0: the range reads them as blank, so
 *  its filled cells are counted from the sheet, less the ones that read as filled. */
function emptyTextZeros(arg: string, collected: ArgumentValue[], context: FunctionContext): number[] {
  const isRange = collected.length > 0 && collected.every((value) => sourceOf(value) === "reference");
  if (!isRange || !context.countFilledCells) return [];
  const filled = collected.filter(({ value }) => value !== "").length;
  return Array.from({ length: Math.max(0, context.countFilledCells(arg.trim()) - filled) }, () => 0);
}

/** A reference too large to lay out, counted from its stored cells: its blanks are skipped, so only those count, and
 *  each filled cell reading as "" (a formula's or a spill's) is a 0, counted from the sheet as `emptyTextZeros` does.
 *  Null for any other argument. */
function storedCountingText(arg: string, context: FunctionContext): (number | SpreadsheetError)[] | null {
  const stored = oversizedCells(arg, context);
  if (!stored) return null;
  const read = aFamilyNumbers("skipped", context);
  const nonEmpty = stored.values.filter((value) => value !== "");
  const filled = context.countFilledCells ? context.countFilledCells(arg.trim()) : nonEmpty.length + (stored.emptyText?.size ?? 0);
  return [...nonEmpty.flatMap((value) => read({ value, source: "reference" })), ...Array.from({ length: Math.max(0, filled - nonEmpty.length) }, () => 0)];
}

/** One argument's values as the A functions count them (see aFamilyReading.ts). */
function argumentCountingText(arg: string, context: FunctionContext, arrayText: ArrayTextReading): (number | SpreadsheetError)[] {
  const stored = storedCountingText(arg, context);
  if (stored) return stored;
  const counting = { ...context, keepsChosenRangeChains: true };
  const collected = collectArgumentValues([arg], counting, blankAwareRangeReader(counting));
  const read = aFamilyNumbers(arrayText, context);
  const counted = collected.flatMap((value) => read({ value: value.value, source: sourceOf(value) }));
  return [...counted, ...emptyTextZeros(arg, collected, context)];
}

const overValuesCountingText =
  (rule: (values: number[]) => CellValue, arrayText: ArrayTextReading = "skipped"): FunctionHandler =>
  (args, context: FunctionContext) => {
    const read = args.flatMap((arg) => argumentCountingText(arg, context, arrayText));
    const firstError = read.find(isSpreadsheetErrorValue);
    return firstError ?? rule(read.filter((value): value is number => typeof value === "number"));
  };

const averageA = (values: number[]): CellValue => computeSnappedAverage(values);

interface DescriptiveFunction {
  name: string;
  handler: FunctionHandler;
  minArgs: number;
  maxArgs: number;
  description: string;
  examples: string[];
}

const SPREADS: [string, (values: number[]) => number | SpreadsheetError, string][] = [
  ["VARA", worksheetSampleVariance, "Returns the sample variance, counting text as 0 and TRUE as 1"],
  ["VARPA", worksheetPopulationVariance, "Returns the population variance, counting text as 0 and TRUE as 1"],
  ["STDEVA", worksheetSampleStdev, "Returns the sample standard deviation, counting text as 0 and TRUE as 1"],
  ["STDEVPA", worksheetPopulationStdev, "Returns the population standard deviation, counting text as 0 and TRUE as 1"],
];

const SPREAD_COUNTING_TEXT: DescriptiveFunction[] = SPREADS.map(([name, spread, description]) => ({
  name,
  handler: overValuesCountingText(spread),
  minArgs: 1,
  maxArgs: MAX_AGGREGATE_ARGS,
  description,
  examples: [`${name}(A2:A100)`],
}));

const DESCRIPTIVE_FUNCTIONS: DescriptiveFunction[] = [
  {
    name: "TRIMMEAN",
    handler: rankedHandler(trimmedMean),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the mean of the values with a share of the largest and smallest left out",
    examples: ["TRIMMEAN(A2:A100, 0.2)"],
  },
  {
    name: "AVEDEV",
    handler: overNumbers(averageDeviation),
    minArgs: 1,
    maxArgs: MAX_AGGREGATE_ARGS,
    description: "Returns the mean absolute deviation from the mean",
    examples: ["AVEDEV(A2:A100)"],
  },
  {
    name: "DEVSQ",
    handler: overNumbers(worksheetSquaredDeviations),
    minArgs: 1,
    maxArgs: MAX_AGGREGATE_ARGS,
    description: "Returns the sum of squared deviations from the mean",
    examples: ["DEVSQ(A2:A100)"],
  },
  {
    name: "SKEW.P",
    handler: overNumbers(populationSkewness),
    minArgs: 1,
    maxArgs: MAX_AGGREGATE_ARGS,
    description: "Returns the skewness of a population",
    examples: ["SKEW.P(A2:A100)"],
  },
  {
    name: "PERCENTILE.EXC",
    handler: rankedHandler(percentileExclusive),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the k-th percentile, k strictly between 0 and 1, excluding the ends",
    examples: ["PERCENTILE.EXC(A2:A100, 0.9)"],
  },
  {
    name: "QUARTILE.EXC",
    handler: rankedHandler(quartileExclusive),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns a quartile (1 to 3), interpolated like PERCENTILE.EXC",
    examples: ["QUARTILE.EXC(A2:A100, 1)"],
  },
  {
    name: "PERCENTRANK.EXC",
    handler: percentRankExclusiveHandler,
    minArgs: 2,
    maxArgs: 3,
    description: "Returns the rank of a value as a share strictly between 0 and 1",
    examples: ["PERCENTRANK.EXC(A2:A100, 42)"],
  },
  {
    name: "RANK.AVG",
    handler: averageRankHandler,
    minArgs: 2,
    maxArgs: 3,
    description: "Returns the rank of a number, tied values sharing the mean of their ranks",
    examples: ["RANK.AVG(A2, A2:A100)", "RANK.AVG(A2, A2:A100, 1)"],
  },
  {
    name: "PROB",
    handler: probabilityHandler,
    minArgs: 3,
    maxArgs: 4,
    description: "Returns the probability that a value lies between two bounds",
    examples: ["PROB(A2:A7, B2:B7, 2, 4)"],
  },
  {
    name: "COUNTBLANK",
    handler: countBlankHandler,
    minArgs: 1,
    maxArgs: 1,
    description: "Counts the empty cells in a range",
    examples: ["COUNTBLANK(A2:A100)"],
  },
  {
    name: "AVERAGEA",
    handler: overValuesCountingText(averageA, "zero"),
    minArgs: 1,
    maxArgs: MAX_AGGREGATE_ARGS,
    description: "Returns the average, counting text as 0 and TRUE as 1",
    examples: ["AVERAGEA(A2:A100)"],
  },
  {
    name: "MAXA",
    handler: overValuesCountingText((values) => (values.length > 0 ? values.reduce((largest, value) => Math.max(largest, value)) : 0)),
    minArgs: 1,
    maxArgs: MAX_AGGREGATE_ARGS,
    description: "Returns the largest value, counting text as 0 and TRUE as 1",
    examples: ["MAXA(A2:A100)"],
  },
  {
    name: "MINA",
    handler: overValuesCountingText((values) => (values.length > 0 ? values.reduce((smallest, value) => Math.min(smallest, value)) : 0)),
    minArgs: 1,
    maxArgs: MAX_AGGREGATE_ARGS,
    description: "Returns the smallest value, counting text as 0 and TRUE as 1",
    examples: ["MINA(A2:A100)"],
  },
  ...SPREAD_COUNTING_TEXT,
  {
    name: "SPEARMAN",
    handler: pairedHandler(spearman),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns Spearman's rank correlation of two ranges",
    examples: ["SPEARMAN(A2:A20, B2:B20)"],
  },
  {
    name: "KENDALL",
    handler: pairedHandler(kendall),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns Kendall's tau-b rank correlation of two ranges",
    examples: ["KENDALL(A2:A20, B2:B20)"],
  },
];

DESCRIPTIVE_FUNCTIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
