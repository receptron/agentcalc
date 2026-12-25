/**
 * Analysis functions: correlation and regression, percentiles and ranks,
 * population spread, and the multi-condition aggregates. The rules live in
 * analysis-math.ts; this file reads the ranges and registers the names.
 */

import { numberArgumentAt, blankAwareRangeReader, functionRegistry, requiredArg, toNumber, type FunctionContext, type FunctionHandler } from "../registry";
import { criteriaMatchArg, type CriteriaMatch } from "../criteriaMatching";
import { candidateRows, orderedCount, orderedSum, readCriteriaCells, readCriteriaRange, sparseOf, type CriteriaRead } from "./criteriaRows";
import { cellAt, countMeetingAll, placesMeetingAll, type SparseCells, type SparseCondition } from "../sparseCells";
import { collectNumbersOrError, overNumbers } from "./statistical";
import { worksheetPopulationStdev, worksheetPopulationVariance } from "./worksheet-spread-math";
import {
  correlation,
  intercept,
  kthLargest,
  kthSmallest,
  percentileInclusive,
  quartileInclusive,
  rankOf,
  rowsMeetingAll,
  rSquared,
  slope,
  storedNumericPairs,
  type RangeCondition,
} from "./analysis-math";
import type { NumericPairs } from "./numericPairs";
import { pairSideCells } from "./pairSides";
import { computeAverage } from "./statistical-math";
import { inReadOrder, readsTableFirst } from "./tableReadOrder";
import { isRangeNumber } from "../numericCoercion";
import { rankOrderAscending } from "../rankOrder";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { PAIRED_PLACES } from "../requiredPlace";

const MAX_AGGREGATE_ARGS = 255;

/** A scalar argument as a number, or the error it evaluated to (`#VALUE!` for text). */
export const scalarArg = (args: string[], context: FunctionContext, index: number): number | SpreadsheetError => numberArgumentAt(context, args, index);

/** How one side of a pairing reads its argument: by default as a range, blank cells kept. */
export type PairSideReader = (context: FunctionContext) => (arg: string) => CellValue[];

/** `(known_y, known_x)` from argument `first` on, read raw so the two ranges stay paired by position; a reference too
 *  large to lay out is paired by its stored cells. */
export const pairsFrom = (
  args: string[],
  context: FunctionContext,
  first = 0,
  sideReader: PairSideReader = blankAwareRangeReader,
): NumericPairs | SpreadsheetError => {
  const readRaw = sideReader(context);
  const side = (index: number): SparseCells => pairSideCells(requiredArg(context, args, index), context, readRaw);
  const ys = side(first);
  return storedNumericPairs(ys, side(first + 1));
};

export const pairedHandler =
  (rule: (pairs: NumericPairs) => number | SpreadsheetError, sideReader?: PairSideReader): FunctionHandler =>
  (args, context) => {
    const pairs = pairsFrom(args, context, 0, sideReader);
    return "ys" in pairs ? rule(pairs) : pairs;
  };

/** `(range, k)`: the numbers in the range and k as a number, k first when the range is a reference. */
export const rankedHandler =
  (rule: (values: number[], k: number) => number | SpreadsheetError): FunctionHandler =>
  (args, context) => {
    const data = requiredArg(context, args, 0);
    const read = inReadOrder(
      readsTableFirst(data),
      () => collectNumbersOrError([data], context),
      () => scalarArg(args, context, 1),
    );
    return isSpreadsheetErrorValue(read) ? read : rule(...read);
  };

/** `(number, ref, [order])`: where the number stands among the numbers in ref, ascending when order
 *  is given and not 0, descending otherwise (rankOrder.ts reads the order). */
export const rankingHandler =
  (rule: (target: number, values: number[], ascending: boolean) => number | SpreadsheetError): FunctionHandler =>
  (args, context) => {
    const target = scalarArg(args, context, 0);
    if (typeof target !== "number") return target;
    const values = collectNumbersOrError([requiredArg(context, args, 1)], context);
    if (!Array.isArray(values)) return values;
    const ascending = args.length > 2 ? rankOrderAscending(context.evaluateFormula(requiredArg(context, args, 2))) : false;
    return typeof ascending === "boolean" ? rule(target, values, ascending) : ascending;
  };

const rankHandler = rankingHandler(rankOf);

/** How a criteria range is read: whole (`wholeRead`), or sparse where it reaches past the sheet. */
type CriteriaReader = (context: FunctionContext, range: string) => CriteriaRead;
const wholeRead: CriteriaReader = (context, range) => ({ dense: readCriteriaRange(context, range) });

interface ReadCondition {
  read: CriteriaRead;
  criteria: CriteriaMatch;
}

/** The `range, criteria` pairs starting at `first`. A range without its criteria is an arity
 *  error, raised by `requiredArg`. */
const conditionsFrom = (args: string[], context: FunctionContext, first: number, reader: CriteriaReader): ReadCondition[] => {
  const pairStarts = Array.from({ length: Math.ceil((args.length - first) / 2) }, (_, index) => first + index * 2);
  return pairStarts.map((start) => ({
    read: reader(context, requiredArg(context, args, start)),
    criteria: criteriaMatchArg(context, args, start + 1),
  }));
};

const rangeCondition = ({ read, criteria }: ReadCondition): RangeCondition | null =>
  "dense" in read
    ? {
        range: read.dense.values,
        matches: criteria.matches,
        candidates: candidateRows(read.dense, criteria),
        isEmptyText: read.dense.isEmptyText,
        matchesEmptyText: criteria.matchesEmptyText,
      }
    : null;

/** The conditions with their ranges read whole, or null when one of them is sparse. */
const denseConditions = (conditions: readonly ReadCondition[]): RangeCondition[] | null => {
  const dense = conditions.map(rangeCondition);
  return dense.every((condition): condition is RangeCondition => condition !== null) ? dense : null;
};

const sparseCondition = ({ read, criteria }: ReadCondition): SparseCondition => ({
  cells: sparseOf(read),
  matches: criteria.matches,
  matchesEmptyText: criteria.matchesEmptyText,
});

/** A matched value that is an error is the answer; one in an unmatched row is not read. */
const firstErrorOr = (values: CellValue[]): CellValue[] | SpreadsheetError => values.find(isSpreadsheetErrorValue) ?? values;

/** The cells of `values` in the rows meeting every condition, row by row. */
function denseMatched(values: readonly CellValue[], conditions: readonly RangeCondition[]): CellValue[] | SpreadsheetError {
  const matched = rowsMeetingAll(values.length, conditions);
  return Array.isArray(matched) ? firstErrorOr(matched.map((row) => values[row] ?? "")) : matched;
}

/** The kept cells of `values` at the places meeting every condition: a blank place adds no value. */
function sparseMatched(values: SparseCells, conditions: readonly SparseCondition[]): CellValue[] | SpreadsheetError {
  const matched = placesMeetingAll(values.size, values.places, conditions);
  return Array.isArray(matched) ? firstErrorOr(matched.map(cellAt(values))) : matched;
}

/** The value range (argument 0) and the conditions after it, each range read with `reader`. */
interface ConditionalReads {
  values: CriteriaRead;
  conditions: ReadCondition[];
}

const conditionalReads = (args: string[], context: FunctionContext, reader: CriteriaReader): ConditionalReads => {
  const values = reader(context, requiredArg(context, args, 0));
  return { values, conditions: conditionsFrom(args, context, 1, reader) };
};

/** The cells of the value range in the rows that meet every condition. */
function matchedOf({ values, conditions }: ConditionalReads): CellValue[] | SpreadsheetError {
  const dense = "dense" in values ? denseConditions(conditions) : null;
  return dense && "dense" in values ? denseMatched(values.dense.values, dense) : sparseMatched(sparseOf(values), conditions.map(sparseCondition));
}

/** The values of the value range (argument 0) in the rows that meet every condition after it, a blank one included. */
export const matchedValues = (args: string[], context: FunctionContext): CellValue[] | SpreadsheetError =>
  matchedOf(conditionalReads(args, context, wholeRead));

/** The matched values as `matchedValues` finds them, but with a range reaching past the sheet read
 *  sparse, so the blank cells there are left out: what an aggregate that skips blanks reads. */
const matchedFilledValues = (args: string[], context: FunctionContext): CellValue[] | SpreadsheetError =>
  matchedOf(conditionalReads(args, context, readCriteriaCells));

/** The sum a lone ordering condition over a range of stored values gives from its order index, or null. */
const soleOrderedSum = ({ values, conditions: [only, ...others] }: ConditionalReads): number | null =>
  only && others.length === 0 ? orderedSum(only.read, only.criteria, values) : null;

const sumifsHandler: FunctionHandler = (args, context) => {
  const reads = conditionalReads(args, context, readCriteriaCells);
  const ordered = soleOrderedSum(reads);
  if (ordered !== null) return ordered;
  const values = matchedOf(reads);
  return Array.isArray(values) ? values.filter(isRangeNumber).reduce((sum: number, value) => sum + toNumber(value), 0) : values;
};

// AVERAGEIFS skips a matched cell that holds no number rather than counting it
// as 0, and answers #DIV/0! when nothing is left to average.
const averageifsHandler: FunctionHandler = (args, context) => {
  const values = matchedFilledValues(args, context);
  if (!Array.isArray(values)) return values;
  const numbers = values.filter(isRangeNumber).map(toNumber);
  return computeAverage(numbers);
};

/** MAXIFS / MINIFS: the extreme of the matched values that hold a number, or 0 when none do. */
const extremeIfsHandler =
  (pick: (left: number, right: number) => number): FunctionHandler =>
  (args, context) => {
    const values = matchedFilledValues(args, context);
    if (!Array.isArray(values)) return values;
    const numbers = values.filter(isRangeNumber).map(toNumber);
    return numbers.length > 0 ? numbers.reduce((extreme, value) => pick(extreme, value)) : 0;
  };

const countifsHandler: FunctionHandler = (args, context) => {
  const conditions = conditionsFrom(args, context, 0, readCriteriaCells);
  if (!Array.isArray(conditions)) return conditions;
  const [only, ...others] = conditions;
  const ordered = only && others.length === 0 ? orderedCount(only.read, only.criteria) : undefined;
  if (ordered !== undefined) return ordered;
  const dense = denseConditions(conditions);
  if (!dense) return countMeetingAll(conditions.map(sparseCondition));
  const matched = rowsMeetingAll(dense[0]?.range.length ?? 0, dense);
  return Array.isArray(matched) ? matched.length : matched;
};

interface AnalysisFunction {
  name: string;
  handler: FunctionHandler;
  minArgs: number;
  maxArgs: number;
  description: string;
  examples: string[];
  groupSize?: number;
}

const ANALYSIS_FUNCTIONS: AnalysisFunction[] = [
  {
    name: "CORREL",
    handler: pairedHandler(correlation),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the correlation coefficient of two ranges",
    examples: ["CORREL(A2:A20, B2:B20)"],
  },
  {
    name: "SLOPE",
    handler: pairedHandler(slope),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the slope of the least-squares line through known_y and known_x",
    examples: ["SLOPE(B2:B20, A2:A20)"],
  },
  {
    name: "INTERCEPT",
    handler: pairedHandler(intercept),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns where the least-squares line crosses the y axis",
    examples: ["INTERCEPT(B2:B20, A2:A20)"],
  },
  {
    name: "RSQ",
    handler: pairedHandler(rSquared),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the square of the correlation coefficient",
    examples: ["RSQ(B2:B20, A2:A20)"],
  },
  {
    name: "PERCENTILE",
    handler: rankedHandler(percentileInclusive),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the k-th percentile (k from 0 to 1), interpolated like PERCENTILE.INC",
    examples: ["PERCENTILE(A2:A100, 0.9)"],
  },
  {
    name: "QUARTILE",
    handler: rankedHandler(quartileInclusive),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns a quartile (0 to 4), interpolated like QUARTILE.INC",
    examples: ["QUARTILE(A2:A100, 1)"],
  },
  {
    name: "LARGE",
    handler: rankedHandler(kthLargest),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the k-th largest value",
    examples: ["LARGE(A2:A100, 3)"],
  },
  {
    name: "SMALL",
    handler: rankedHandler(kthSmallest),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the k-th smallest value",
    examples: ["SMALL(A2:A100, 3)"],
  },
  {
    name: "RANK",
    handler: rankHandler,
    minArgs: 2,
    maxArgs: 3,
    description: "Returns the rank of a number in a range (largest first unless order is non-zero)",
    examples: ["RANK(A2, A2:A100)", "RANK(A2, A2:A100, 1)"],
  },
  {
    name: "STDEVP",
    handler: overNumbers(worksheetPopulationStdev),
    minArgs: 1,
    maxArgs: MAX_AGGREGATE_ARGS,
    description: "Returns the population standard deviation",
    examples: ["STDEVP(A2:A100)"],
  },
  {
    name: "VARP",
    handler: overNumbers(worksheetPopulationVariance),
    minArgs: 1,
    maxArgs: MAX_AGGREGATE_ARGS,
    description: "Returns the population variance",
    examples: ["VARP(A2:A100)"],
  },
  {
    name: "SUMIFS",
    handler: sumifsHandler,
    minArgs: 3,
    maxArgs: MAX_AGGREGATE_ARGS,
    groupSize: PAIRED_PLACES,
    description: "Sums the cells whose rows meet every condition",
    examples: ['SUMIFS(C2:C100, A2:A100, "East", B2:B100, ">10")'],
  },
  {
    name: "COUNTIFS",
    handler: countifsHandler,
    minArgs: 2,
    maxArgs: MAX_AGGREGATE_ARGS,
    groupSize: PAIRED_PLACES,
    description: "Counts the rows that meet every condition",
    examples: ['COUNTIFS(A2:A100, "East", B2:B100, ">10")'],
  },
  {
    name: "MAXIFS",
    handler: extremeIfsHandler(Math.max),
    minArgs: 3,
    maxArgs: MAX_AGGREGATE_ARGS,
    groupSize: PAIRED_PLACES,
    description: "Returns the largest value whose row meets every condition (0 when none does)",
    examples: ['MAXIFS(C2:C100, A2:A100, "East")'],
  },
  {
    name: "MINIFS",
    handler: extremeIfsHandler(Math.min),
    minArgs: 3,
    maxArgs: MAX_AGGREGATE_ARGS,
    groupSize: PAIRED_PLACES,
    description: "Returns the smallest value whose row meets every condition (0 when none does)",
    examples: ['MINIFS(C2:C100, A2:A100, "East")'],
  },
  {
    name: "AVERAGEIFS",
    handler: averageifsHandler,
    minArgs: 3,
    maxArgs: MAX_AGGREGATE_ARGS,
    groupSize: PAIRED_PLACES,
    description: "Averages the cells whose rows meet every condition",
    examples: ['AVERAGEIFS(C2:C100, A2:A100, "East")'],
  },
];

ANALYSIS_FUNCTIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
