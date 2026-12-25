/**
 * ISBETWEEN, AVERAGE.WEIGHTED and MARGINOFERROR, from Google Sheets. The rules live in
 * sheets-statistics-math.ts; MARGINOFERROR is Google's own definition over CONFIDENCE.T.
 */

import {
  numberArgumentAt,
  answersTable,
  blankAwareRangeReader,
  flagArgument,
  functionRegistry,
  numberArgument,
  requiredArg,
  type FunctionContext,
  type FunctionHandler,
} from "../registry";
import { isSoleRangeReference, isSoleReference } from "../spillCandidate";
import { rowsOfRange } from "../cellArray";
import { finiteOrNum, isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray } from "../types";
import { blockKeptCells, blockShape, isSparse, type CellBlock } from "./cellBlock";
import { oversizedCells, pairedSides, type PairSide } from "./pairSides";
import { firstError, isBetween, weightedAverage, weightedPairs, type Weighted } from "./sheets-statistics-math";
import { invalidRefError } from "../formulaError";
import { failureAsValue } from "../argumentFailure";
import { namesMissingSheet } from "../rangeArguments";
import { allRead, isLeftOut, tableArg, type Read } from "./table-args";
import { soleErrorOf } from "./soleError";
import { collectNumbersOrError } from "./statistical";
import { sampleStdev } from "./statistical-math";
import { exactSampleStdev, needsExactWork } from "./exact-sample-statistics-math";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";
import { confidenceT } from "./distributions";
import { PAIRED_PLACES } from "../requiredPlace";

// A bound's inclusiveness when it is left out (Google: "TRUE by default").
const INCLUSIVE_BY_DEFAULT = true;
// AVERAGE.WEIGHTED's values and weights come in pairs; Excel's argument limit, rounded to a whole pair.
const MAX_WEIGHTED_ARGS = 254;

const inclusiveArg = (args: string[], context: FunctionContext, index: number): Read<boolean> =>
  isLeftOut(args, index) ? INCLUSIVE_BY_DEFAULT : flagArgument(requiredArg(context, args, index), context);

// ISBETWEEN(value_to_compare, lower_value, upper_value, [lower_value_is_inclusive], [upper_value_is_inclusive])
const isBetweenHandler: FunctionHandler = (args, context) => {
  const [value, lower, upper] = [0, 1, 2].map((index) => numberArgument(requiredArg(context, args, index), context));
  const inclusive = allRead([inclusiveArg(args, context, 3), inclusiveArg(args, context, 4)]);
  if (isSpreadsheetErrorValue(inclusive)) return inclusive;
  const [lowerInclusive = INCLUSIVE_BY_DEFAULT, upperInclusive = INCLUSIVE_BY_DEFAULT] = inclusive;
  return isBetween(value ?? 0, { lower: lower ?? 0, upper: upper ?? 0, lowerInclusive, upperInclusive });
};

/** A reference's cells with a blank read as "", so its pair is left out rather than counted as 0;
 *  null for an argument that is not a reference. */
function referenceCells(arg: string, context: FunctionContext): CellArray | null {
  if (isSoleRangeReference(arg)) return rowsOfRange(arg, blankAwareRangeReader(context));
  if (!isSoleReference(arg)) return null;
  return [[context.isBlankReference?.(arg) === true ? "" : context.evaluateFormula(arg)]];
}

/** One AVERAGE.WEIGHTED argument as a table: a reference's or an array's cells, or one value written
 *  directly, read as a number (`"5"` is 5, other text #VALUE!). */
export function weightedTable(args: string[], context: FunctionContext, index: number): CellArray | SpreadsheetError {
  const arg = requiredArg(context, args, index);
  const cells = referenceCells(arg, context);
  if (cells !== null) return cells;
  if (answersTable(arg)) {
    const table = tableArg(args, context, index);
    return soleErrorOf(table) ?? table;
  }
  const number = numberArgumentAt(context, args, index);
  return isSpreadsheetErrorValue(number) ? number : [[number]];
}

/** Throws the whole formula's #REF! for the first argument that is a direct reference to a sheet the workbook lacks. */
export function throwOnMissingSheet(args: readonly string[], context: FunctionContext): void {
  const missing = args.find((arg) => namesMissingSheet(arg, context.sheetNames));
  if (missing !== undefined) throw invalidRefError(missing);
}

/** The pairs of the values and weights at `index` and `index + 1`, the first error the answer: an error cell in the
 *  values before the weights' failure. A direct reference to a sheet the workbook lacks, in either, is the whole
 *  formula's #REF!, whatever the other holds. */
export function pairsAt(args: string[], context: FunctionContext, index: number): Weighted[] | SpreadsheetError {
  throwOnMissingSheet([args[index] ?? "", args[index + 1] ?? ""], context);
  const read = (at: number): WeightedSide | SpreadsheetError =>
    oversizedCells(args[at] ?? "", context) ?? failureAsValue(() => weightedTable(args, context, at))(args[at] ?? "");
  const values = read(index);
  if (isSpreadsheetErrorValue(values)) return values;
  const weights = read(index + 1);
  if (isSpreadsheetErrorValue(weights)) return firstError(blockKeptCells(values)) ?? weights;
  return isTable(values) && isTable(weights) ? weightedPairs(values, weights) : storedWeightedPairs(values, weights);
}

/** A side as a table, or the stored cells of a reference too large to lay out. */
export type WeightedSide = CellBlock;

const isTable = (side: WeightedSide): side is CellArray => !isSparse(side);

/** Whether two sides, one of them stored, have the same rows and columns; a table whose rows differ in length has
 *  none a stored side shares. */
export function storedShapesAgree(first: WeightedSide, second: WeightedSide): boolean {
  const [one, other] = [blockShape(first), blockShape(second)];
  return one.even && other.even && one.height === other.height && one.width === other.width;
}

/** A side read as one line in reading order. */
export const sideLine = (side: WeightedSide): PairSide => (isTable(side) ? side.flat() : side);

/** `weightedPairs` where a side is stored: a different shape #VALUE!, then the first error cell, values before
 *  weights, then the places where both hold a number. */
function storedWeightedPairs(values: WeightedSide, weights: WeightedSide): Weighted[] | SpreadsheetError {
  if (!storedShapesAgree(values, weights)) return VALUE_ERROR;
  const pairs = pairedSides(sideLine(values), sideLine(weights));
  return "ys" in pairs ? pairs.ys.map((value, at) => ({ value, weight: pairs.xs[at] ?? 0 })) : pairs;
}

// AVERAGE.WEIGHTED(values, weights, [additional values, additional weights], …)
const averageWeightedHandler: FunctionHandler = (args, context) => {
  if (args.length % 2 !== 0) throw new Error("AVERAGE.WEIGHTED requires values and weights in pairs");
  throwOnMissingSheet(args, context);
  const read = Array.from({ length: args.length / 2 }, (_, pair) => pairsAt(args, context, pair * 2));
  const error = read.find(isSpreadsheetErrorValue);
  if (error !== undefined) return error;
  return weightedAverage(read.flatMap((pairs) => (isSpreadsheetErrorValue(pairs) ? [] : pairs)));
};

// MARGINOFERROR(range, confidence) = CONFIDENCE.T(1 - confidence, STDEV(range), COUNT(range)), as Google defines it.
const marginOfErrorHandler: FunctionHandler = (args, context) => {
  const values = collectNumbersOrError([requiredArg(context, args, 0)], context);
  if (isSpreadsheetErrorValue(values)) return values;
  const confidence = numberArgument(requiredArg(context, args, 1), context);
  if (values.length >= MIN_SPREAD_COUNT && needsExactWork(values)) return scaledMargin(exactSampleStdev(values), confidence, values.length);
  const spread = sampleStdev(values);
  return isSpreadsheetErrorValue(spread) ? spread : confidenceT([1 - confidence, spread, values.length]);
};

// A sample spread needs two values.
const MIN_SPREAD_COUNT = 2;

/** CONFIDENCE.T is the spread times t/√n, so a spread carried with its power apart meets that factor before the power. */
function scaledMargin(spread: ScaledNumber, confidence: number, count: number): number | SpreadsheetError {
  if (spread.mantissa === 0) return confidenceT([1 - confidence, 0, count]);
  const factor = confidenceT([1 - confidence, 1, count]);
  return typeof factor === "number" ? finiteOrNum(timesPowerOfTwo(spread.mantissa * factor, spread.exponent)) : factor;
}

functionRegistry.register({
  name: "ISBETWEEN",
  handler: isBetweenHandler,
  minArgs: 3,
  maxArgs: 5,
  description: "TRUE when a number lies between two others, each end counted unless its flag is FALSE (Google Sheets)",
  examples: ["ISBETWEEN(7.9, 1.2, 12.45)", "ISBETWEEN(A2, 0, 100, TRUE, FALSE)"],
  category: "Operator",
});

functionRegistry.register({
  name: "AVERAGE.WEIGHTED",
  handler: averageWeightedHandler,
  minArgs: 2,
  maxArgs: MAX_WEIGHTED_ARGS,
  groupSize: PAIRED_PLACES,
  description: "Returns the average of values weighted by the weights beside them, in value-weight pairs (Google Sheets)",
  examples: ["AVERAGE.WEIGHTED(B2:B6, C2:C6)", "AVERAGE.WEIGHTED(10, 1, 20, 3)"],
  category: "Statistical",
});

functionRegistry.register({
  name: "MARGINOFERROR",
  handler: marginOfErrorHandler,
  minArgs: 2,
  maxArgs: 2,
  description: "Returns the margin of error of a sample's mean at a confidence level, by Student's t (Google Sheets)",
  examples: ["MARGINOFERROR(A1:A7, 0.95)"],
  category: "Statistical",
});
