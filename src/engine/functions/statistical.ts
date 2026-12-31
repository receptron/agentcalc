/**
 * Statistical Functions
 */

import { enterReadAheadArgument, leaveReadAheadArgument } from "../readAheadValues";
import type { DateOrder } from "../timeText";

import { alignedValueRange } from "../alignedRange";
import { snappedSum } from "../cancellationSnap";
import {
  functionRegistry,
  blankAwareRangeReader,
  requiredArg,
  toNumber,
  answersTable,
  rawRangeReader,
  type FunctionContext,
  type FunctionHandler,
  type RangeGetter,
} from "../registry";
import { criteriaMatchArg, type CriteriaMatch } from "../criteriaMatching";
import {
  computeSnappedAverage,
  computeMedian,
  computeMode,
  computeModes,
  modeWrittenNumbers,
  writtenValueNumber,
  type WrittenValueReading,
} from "./statistical-math";
import { overflowSafe } from "./overflowSafe";
import { worksheetSampleStdev, worksheetSampleVariance } from "./worksheet-spread-math";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, REF_ERROR, spreadsheetError, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { emptyListReading, type EmptyListReading } from "../emptyListArgument";
import { isRangeNumber, toScalarNumber } from "../numericCoercion";
import type { CellValue } from "../types";
import { cellsOf } from "../cellArray";
import { aggregateChosenOf, chainReadingFor, followsToHandingChoice, handsDecidingOperands, readerArgument, writtenInPlace } from "./chosenArgument";
import { sampleMean } from "./sampleMean";
import { isFormulaError } from "../formulaError";
import { blankedLiterals } from "../percentOperator";
import { mayHoldDecisions } from "../heldDecisionVeto";
import { isUnion, unionPieces } from "../referenceAreas";
import { parseArrayConstant } from "../arrayExpression";
import { stripOuterParens } from "../outerParens";
import { wholeNumbersOrError } from "./wholeNumberReading";
import { orderedCount, orderedSum, readCriteriaCells, rowsMatching, sparseOf, type CriteriaRead } from "./criteriaRows";
import { cellAt, countMeetingAll, placesMatchingWithValues } from "../sparseCells";
import { blankReferenceAnswer } from "../blankReferenceArgument";
import { isCellReferenceArgument } from "../cellReferenceArgument";
import { withOneValueHoldsWritten } from "../oneValueHolds";
import { isHeldValueCall } from "./let-lambda";
import { readsCatcherChain } from "../passingRangeEnd";
import { holdsWrittenValues, resolveChoiceRanges } from "../choiceRanges";
import { ownFormula } from "../referenceCalls";
import { withRangeChainsBoundedInEvaluatorForm } from "../evaluatorFormReading";
import { isSoleReference } from "../spillCandidate";

// Excel accepts up to 255 arguments for its aggregate functions.
const MAX_AGGREGATE_ARGS = 255;

/** One value an argument contributed, tagged by where it came from. A range cell
 *  was already filtered by the range getter; a scalar is whatever the argument
 *  evaluated to and may hold no number at all; an array constant's element is read as a range's
 *  cell, flagged for the readers that tell the two apart. */
export interface ArgumentValue {
  value: CellValue;
  isScalar: boolean;
  fromArrayConstant?: boolean;
  /** Set where `value` is the error a call's calculation failed with, rather than a value it answered. */
  failed?: boolean;
}

/** Whether an aggregate reads `arg` as a table: a held value written alone stays one, while one inside a calculation
 *  marked as answering one value answers a table only where its text written in place would (`ISNUMBER(d)`). */
const readsAsTable = (arg: string): boolean => answersTable(isHeldValueCall(stripOuterParens(arg)) ? arg : withOneValueHoldsWritten(arg));

/** The values one argument contributes. A choosing call one value decides is read as Excel reads it:
 *  its chosen argument as if written in its place, or its one value (`SUM(CHOOSE(2,B1:B3,TRUE))` counts the TRUE).
 *  Only an argument written directly in the aggregate (`direct`) reads a catcher chain (`passedChainText`): a chosen
 *  one was decided by reading the choice's arguments as before. */
function argumentValues(arg: string, context: FunctionContext, readRange: RangeGetter, direct = true): ArgumentValue[] {
  const chosen = aggregateChosenOf(arg, context);
  if (chosen?.kind === "argument")
    return followsToHandingChoice(arg, chosen.text)
      ? choiceArgumentValues(chosen.text, context, readRange, false)
      : argumentValues(chosen.text, context, readRange, false);
  if (chosen?.kind === "value") return [{ value: chosen.value, isScalar: true }];
  // A call that may answer a table is read as a range is, its cells as a range's (`SUM(SORT(A1:A9))`).
  if (chosen || isCellReferenceArgument(arg)) return rangeArgumentValues(arg, readRange(arg));
  if (readsAsTable(arg)) return rangeArgumentValues(arg, calledCellsOrFailure(arg, readRange));
  const passed = direct ? passedChainText(arg, context) : null;
  if (passed !== null && isSoleReference(passed)) return rangeArgumentValues(passed, readRange(passed));
  return [{ value: context.evaluateFormula(passed ?? arg), isScalar: true }];
}

/** `arg`, a range chain `readsCatcherChain` permits, with each catcher written as the cell it passes, read now in the
 *  argument's turn; null where nothing is written in. */
function passedChainText(arg: string, context: FunctionContext): string | null {
  const evaluatorContext = context.evaluatorContext;
  if (evaluatorContext === undefined) return null;
  const reading = { ownFormula: () => ownFormula(evaluatorContext), holdsWrittenValues: holdsWrittenValues(evaluatorContext) };
  if (!readsCatcherChain(arg, reading)) return null;
  const resolved = resolveChoiceRanges(arg, evaluatorContext);
  return resolved === arg ? null : withRangeChainsBoundedInEvaluatorForm(resolved);
}

/** The cells read for `arg`, as a range's; a failure read in their place as a value written there. */
function rangeArgumentValues(arg: string, cells: CellValue[] | SpreadsheetError): ArgumentValue[] {
  if (!Array.isArray(cells)) return [{ value: cells, isScalar: true, failed: true }];
  const fromArrayConstant = parseArrayConstant(stripOuterParens(arg)) !== null;
  return cells.map((value) => ({ value, isScalar: false, fromArrayConstant }));
}

/** The cells of the call `arg`, or the error its calculation fails with, so an earlier argument's error still answers
 *  first (`SUM(NA(),SORT(1/0))` is #N/A, as with LET). A #REF! failure fails the whole call; so does any call with a
 *  `!` outside its texts in a cell whose formula may name a missing sheet (heldDecisionVeto.ts), so a missing sheet,
 *  however named (`INDIRECT("XX!A1")`, `@XX!A1`), stops it before a later draw. */
function calledCellsOrFailure(arg: string, readRange: RangeGetter): CellValue[] | SpreadsheetError {
  if (!mayHoldDecisions() && blankedLiterals(arg).includes("!")) return readRange(arg);
  try {
    return readRange(arg);
  } catch (failure) {
    if (isFormulaError(failure) && failure.display !== REF_ERROR.code) return spreadsheetError(failure.display);
    throw failure;
  }
}

/** `argumentValues` of a choice whose decision may hand its tables on, its deciding and calculating sharing one scope
 *  (readAheadValues.ts). Only such a choice keeps anything there, so other arguments are read without one. */
function choiceArgumentValues(arg: string, context: FunctionContext, readRange: RangeGetter, direct = true): ArgumentValue[] {
  enterReadAheadArgument(context.currentCell, arg);
  try {
    return argumentValues(arg, context, readRange, direct);
  } finally {
    leaveReadAheadArgument();
  }
}

const EMPTY_ARGUMENT_VALUES: Readonly<Record<EmptyListReading, ArgumentValue[]>> = {
  zero: [{ value: 0, isScalar: true }],
  valueError: [{ value: VALUE_ERROR, isScalar: true }],
  leftOut: [],
};

export const collectArgumentValues = (args: string[], context: FunctionContext, readRange: RangeGetter): ArgumentValue[] =>
  args.flatMap((rawArg) => {
    const arg = rawArg?.trim();
    if (!arg) return EMPTY_ARGUMENT_VALUES[emptyListReading(context.functionName)];
    const reading = chainReadingFor(arg, context);
    return handsDecidingOperands(arg) ? choiceArgumentValues(arg, reading, readRange) : argumentValues(arg, reading, readRange);
  });

/** The numbers an aggregate reads from its arguments, or the first error among them in argument
 *  order — an error cell in a range, or an argument that evaluated to one — read in one pass, so
 *  no argument is read or evaluated twice. A range keeps only the cells that hold a number, as the
 *  numeric read does. */
/** Which values of a range or an array an aggregate keeps as numbers. */
export type RangeValueTest = (value: CellValue) => boolean;

/** How an aggregate reads an error it collects, by whether it was written as the argument (`isScalar`)
 *  or read from a range or an array: as itself, unless a function reads one otherwise. */
export type CollectedErrorReading = (error: SpreadsheetError, isScalar: boolean) => SpreadsheetError;

const asCollected: CollectedErrorReading = (error) => error;

export const collectNumbersOrError = (
  args: string[],
  context: FunctionContext,
  keeps: RangeValueTest = isRangeNumber,
  readsWritten: WrittenValueReading = writtenValueNumber,
  readError: CollectedErrorReading = asCollected,
): number[] | SpreadsheetError => {
  const areas = args.flatMap(unionAreas);
  if (!context.getRangeValuesKeepingBlanks) return numbersOrErrorWithoutBlankRead(areas, context, readsWritten, readError);
  const read = collectArgumentValues(areas, context, context.getFilledRangeValues ?? context.getRangeValuesKeepingBlanks).flatMap(
    aggregateNumber(keeps, context, readsWritten, readError),
  );
  return read.find(isSpreadsheetErrorValue) ?? read.filter((value): value is number => typeof value === "number");
};

/** An argument that is a union (`(A1:A3,C1)`) as its areas, as Excel reads a union given for numbers; any other as itself. */
const unionAreas = (arg: string): string[] => (isUnion(arg.trim()) ? (unionPieces(arg.trim()) ?? [arg]) : [arg]);

/** One collected value as an aggregate counts it. A value written as an argument is read the way
 *  Excel reads it there — a logical value as 1 or 0, numeric text as its number, other text as
 *  #VALUE! — while a range's text, logical values and blanks are skipped. */
const aggregateNumber =
  (keeps: RangeValueTest, dateOrder: DateOrder, readsWritten: WrittenValueReading, readError: CollectedErrorReading) =>
  ({ value, isScalar }: ArgumentValue): (number | SpreadsheetError)[] => {
    if (isSpreadsheetErrorValue(value)) return [readError(value, isScalar)];
    if (isScalar) return readsWritten(value, dateOrder);
    return keeps(value) ? [toNumber(value)] : [];
  };

/** A host without the blank-aware read cannot tell a blank from a 0 in one read, so its errors
 *  come from the raw read and its numbers from the numeric read — two reads, for that host only. */
function numbersOrErrorWithoutBlankRead(
  args: string[],
  context: FunctionContext,
  readsWritten: WrittenValueReading,
  readError: CollectedErrorReading,
): number[] | SpreadsheetError {
  const perArgument = args
    .map((rawArg) => rawArg?.trim() ?? "")
    .filter((arg) => arg !== "")
    .map((arg): { error?: SpreadsheetError; numbers: number[] } => {
      if (isCellReferenceArgument(arg)) {
        const error = context.getRangeValuesRaw?.(arg).find(isSpreadsheetErrorValue);
        return { error: error && readError(error, false), numbers: context.getRangeValues(arg).map(toNumber) };
      }
      const read = readsWritten(context.evaluateFormula(arg), context);
      const error = read.find(isSpreadsheetErrorValue);
      return { error: error && readError(error, true), numbers: read.filter((value): value is number => typeof value === "number") };
    });
  return perArgument.find(({ error }) => error)?.error ?? perArgument.flatMap(({ numbers }) => numbers);
}

/** The cells of a range read blank-aware that hold a number, as numbers — what the numeric read keeps. */
export const rangeNumbers = (values: readonly CellValue[]): number[] => values.filter(isRangeNumber).map(toNumber);

/** GCD, LCM and MULTINOMIAL: a reference to one blank cell is left out, while a blank inside a
 *  larger range is read as the raw read gives it, 0, as Excel's recorded answers show. */
export const overWholeNumbers =
  (rule: (values: number[]) => CellValue): FunctionHandler =>
  (args, context) => {
    const areas = args.filter((arg) => arg.trim() !== "" && context.isBlankReference?.(arg.trim()) !== true);
    const values = collectArgumentValues(areas, context, rawRangeReader(context)).map(({ value }) => value);
    const numbers = wholeNumbersOrError(values, context);
    return Array.isArray(numbers) ? rule(numbers) : numbers;
  };

/** The handler's rule over the numbers of its arguments, or the first error among them. */

export const overNumbers =
  (rule: (values: number[]) => CellValue, keeps: RangeValueTest = isRangeNumber, readsWritten: WrittenValueReading = writtenValueNumber): FunctionHandler =>
  (args, context) => {
    const values = collectNumbersOrError(args, context, keeps, readsWritten);
    return Array.isArray(values) ? rule(values) : values;
  };

// Every value the arguments hold, each cell as it is: COUNTA counts non-empty cells, so text must
// survive the trip.
const collectRawValues = (args: string[], context: FunctionContext): CellValue[] =>
  collectArgumentValues(args, context, blankAwareRangeReader(context)).map(({ value }) => value);

const sumHandler = overNumbers(snappedSum);

// Multi-argument collection (#2360) feeding the empty-range error rule (#2501).
const averageHandler = overNumbers(computeSnappedAverage);

// A reduce, not Math.max(...values): spreading a large range overflows the call stack.
const maxHandler = overNumbers((values) => (values.length > 0 ? values.reduce((top, value) => Math.max(top, value)) : 0));

const minHandler = overNumbers((values) => (values.length > 0 ? values.reduce((low, value) => Math.min(low, value)) : 0));

// COUNT counts NUMBERS, so it cannot go through the lenient numeric collection
// the other aggregates share: `toNumber("text")` is 0, which made COUNT("text")
// answer 1 where Excel answers 0 (Codex review). A range cell reached the list
// only by being numeric already; a scalar has to be asked.
const countsAsNumber =
  (dateOrder: DateOrder) =>
  ({ value, isScalar }: ArgumentValue): boolean =>
    !isScalar || typeof toScalarNumber(value, dateOrder) === "number";

const countHandler: FunctionHandler = (args, context) =>
  collectArgumentValues(args, context, context.getRangeNumbersKeepingBlanks ?? context.getRangeValues).filter(countsAsNumber(context)).length;

const medianHandler = overNumbers(computeMedian);

/** MODE's family reads an argument naming one blank cell as #VALUE!, after any error before it. */
const blankFirst =
  (handler: FunctionHandler): FunctionHandler =>
  (args, context) => {
    const errorAmong = (before: string[]): SpreadsheetError | undefined => {
      const values = collectNumbersOrError(before, context, isRangeNumber, modeWrittenNumbers);
      return Array.isArray(values) ? undefined : values;
    };
    return blankReferenceAnswer(args, context.isBlankReference, errorAmong) ?? handler(args, context);
  };

const modeHandler = blankFirst(overNumbers(computeMode, isRangeNumber, modeWrittenNumbers));

// MODE.MULT answers a column, one mode per row.
const modeMultHandler: FunctionHandler = blankFirst((args, context) => {
  const values = collectNumbersOrError(args, context, isRangeNumber, modeWrittenNumbers);
  if (!Array.isArray(values)) return values;
  const modes = computeModes(values);
  return Array.isArray(modes) ? modes.map((mode) => [mode]) : modes;
});

const stdevHandler = overNumbers(worksheetSampleStdev);

const varHandler = overNumbers(worksheetSampleVariance);

const isFilledValue = (value: CellValue): boolean => value !== null && value !== undefined && value !== "";

/** COUNTA of one argument: the filled cells of a reference, or 1 for a non-empty scalar. A host
 *  without `countFilledCells` reads the reference's values, which cannot tell a formula's ""
 *  from a blank. */
const countaOf = (written: string, context: FunctionContext): number => {
  // A call answering a reference (`TAKE(A1:A3,2)`) is counted as that reference, its blank cells skipped.
  const arg = writtenInPlace(written, context);
  if (isCellReferenceArgument(arg) && context.countFilledCells) return context.countFilledCells(arg);
  // A table has no blank cells: empty text in one is text, and COUNTA counts every cell.
  if (answersTable(arg) && context.evaluateValue) return cellsOf(context.evaluateValue(arg)).length;
  return collectRawValues([arg], context).filter(isFilledValue).length;
};

/** `countaOf` of a choice whose decision may hand its tables on, read in that choice's scope as `choiceArgumentValues` is. */
function choiceCountaOf(arg: string, context: FunctionContext): number {
  enterReadAheadArgument(context.currentCell, arg);
  try {
    return countaOf(arg, context);
  } finally {
    leaveReadAheadArgument();
  }
}

/** COUNTA, each argument read in place of a choice literals decide (`readerArgument`) where `readsChosen`. */
const countaReader =
  (readsChosen: boolean): FunctionHandler =>
  (args, context) =>
    args.reduce((count, rawArg) => {
      const written = rawArg?.trim();
      if (!written) return count + EMPTY_ARGUMENT_VALUES[emptyListReading(context.functionName)].length;
      const arg = readsChosen ? readerArgument(written) : written;
      return count + (handsDecidingOperands(arg) ? choiceCountaOf(arg, context) : countaOf(arg, context));
    }, 0);

const countaHandler = countaReader(true);
/** COUNTA reading each argument as written, as AGGREGATE's function 3 reads its references. */
export const countaAsWritten = countaReader(false);

const countifHandler: FunctionHandler = (args, context) => {
  const range = readCriteriaCells(context, requiredArg(context, args, 0));
  const criteria = criteriaMatchArg(context, args, 1);
  return "sparse" in range
    ? countMeetingAll([{ cells: range.sparse, matches: criteria.matches, matchesEmptyText: criteria.matchesEmptyText }])
    : (orderedCount(range, criteria) ?? rowsMatching(range.dense, criteria).length);
};

/** The criteria range, the matcher and the value range SUMIF and AVERAGEIF both
 *  read. Both value ranges are RAW, not numeric-only: dropping blanks would
 *  shift the value range out of alignment with the (raw) criteria range, so a
 *  blank would pull a later row's number into an earlier match (#2358). */
const readConditionalRanges = (args: string[], context: FunctionContext) => {
  const criteriaRef = requiredArg(context, args, 0);
  // A value range of another size is read from its top-left cell over the criteria range's size.
  const valueRef = args.length === 3 ? alignedValueRange(requiredArg(context, args, 2), criteriaRef) : criteriaRef;
  return {
    criteriaRange: readCriteriaCells(context, criteriaRef),
    valueRange: readCriteriaCells(context, valueRef),
    criteria: criteriaMatchArg(context, args, 1),
  };
};

/** The rows the criteria matches, ascending, and the value range's cell in each row. A row blank in
 *  both ranges adds nothing, so where either range is sparse only the rows holding a cell are tested. */
function matchedRowValues(
  criteriaRange: CriteriaRead,
  valueRange: CriteriaRead,
  criteria: CriteriaMatch,
): { rows: number[]; valueAt: (row: number) => CellValue } {
  if ("dense" in criteriaRange && "dense" in valueRange) {
    const valueCells = valueRange.dense.values;
    return { rows: rowsMatching(criteriaRange.dense, criteria), valueAt: (row) => valueCells[row] ?? "" };
  }
  const values = sparseOf(valueRange);
  return {
    rows: placesMatchingWithValues({ cells: sparseOf(criteriaRange), matches: criteria.matches, matchesEmptyText: criteria.matchesEmptyText }, values),
    valueAt: cellAt(values),
  };
}

interface MatchedTotals {
  sum: number;
  count: number;
  /** The first matched value that is an error, which is then the answer, as in Excel. */
  error?: SpreadsheetError;
}

/** Sum the values in the matched rows, and count the matched values that are numbers. The two
 *  ranges stay row-aligned, so a matched row with no number adds 0 to the sum and nothing to the
 *  count: SUMIF and AVERAGEIF skip a blank or text value, numeric text included, as Excel does. An
 *  error in an unmatched row, or in the criteria range, is not read. */
const aggregateMatchedRows = (matchedRows: readonly number[], valueAt: (row: number) => CellValue): MatchedTotals => {
  const values = matchedRows.map((row) => valueAt(row));
  const error = values.find(isSpreadsheetErrorValue);
  const numbers = values.filter((value) => !isSpreadsheetErrorValue(value) && isRangeNumber(value));
  const totals: MatchedTotals = { sum: numbers.reduce<number>((sum, value) => sum + toNumber(value), 0), count: numbers.length };
  return error === undefined ? totals : { ...totals, error };
};

const sumifHandler: FunctionHandler = (args, context) => {
  const { criteriaRange, valueRange, criteria } = readConditionalRanges(args, context);
  const ordered = orderedSum(criteriaRange, criteria, valueRange);
  if (ordered !== null) return ordered;
  const { rows, valueAt } = matchedRowValues(criteriaRange, valueRange, criteria);
  const { sum, error } = aggregateMatchedRows(rows, valueAt);
  return error ?? sum;
};

/** The numbers of the matched rows, in row order: what AVERAGEIF adds up. */
const matchedAddends = (matchedRows: readonly number[], valueAt: (row: number) => CellValue): number[] =>
  matchedRows.flatMap((row) => rangeNumbers([valueAt(row)]));

const averageifHandler: FunctionHandler = (args, context) => {
  const { criteriaRange, valueRange, criteria } = readConditionalRanges(args, context);
  const { rows, valueAt } = matchedRowValues(criteriaRange, valueRange, criteria);
  const { count, error } = aggregateMatchedRows(rows, valueAt);
  if (error) return error;
  // Excel returns #DIV/0! when no cell matches (the average of nothing is
  // undefined), rather than a silent 0.
  if (count === 0) return DIV_ZERO_ERROR;
  return overflowSafe(sampleMean, 1)(matchedAddends(rows, valueAt));
};

// Register all statistical functions
functionRegistry.register({
  name: "SUM",
  handler: sumHandler,
  minArgs: 1,
  maxArgs: MAX_AGGREGATE_ARGS,
  description: "Returns the sum of all numbers in a range",
  examples: ["SUM(A1:A10)", "SUM(B2:B20)"],
  category: "Statistical",
});

functionRegistry.register({
  name: "AVERAGE",
  handler: averageHandler,
  minArgs: 1,
  maxArgs: MAX_AGGREGATE_ARGS,
  description: "Returns the average (arithmetic mean) of numbers in a range",
  examples: ["AVERAGE(A1:A10)", "AVERAGE(B2:B20)"],
  category: "Statistical",
});

functionRegistry.register({
  name: "MAX",
  handler: maxHandler,
  minArgs: 1,
  description: "Returns the largest value in a range",
  examples: ["MAX(A1:A10)", "MAX(B2:B20)"],
  category: "Statistical",
});

functionRegistry.register({
  name: "MIN",
  handler: minHandler,
  minArgs: 1,
  description: "Returns the smallest value in a range",
  examples: ["MIN(A1:A10)", "MIN(B2:B20)"],
  category: "Statistical",
});

functionRegistry.register({
  name: "COUNT",
  handler: countHandler,
  minArgs: 1,
  maxArgs: MAX_AGGREGATE_ARGS,
  description: "Counts the number of cells in a range",
  examples: ["COUNT(A1:A10)", "COUNT(B2:B20)"],
  category: "Statistical",
});

functionRegistry.register({
  name: "MEDIAN",
  handler: medianHandler,
  minArgs: 1,
  maxArgs: MAX_AGGREGATE_ARGS,
  description: "Returns the median (middle) value in a range",
  examples: ["MEDIAN(A1:A10)", "MEDIAN(B2:B20)"],
  category: "Statistical",
});

functionRegistry.register({
  name: "MODE.MULT",
  handler: modeMultHandler,
  minArgs: 1,
  maxArgs: MAX_AGGREGATE_ARGS,
  description: "Returns every most frequently occurring value, as a column",
  examples: ["MODE.MULT(A1:A10)"],
  category: "Statistical",
  spills: true,
});

functionRegistry.register({
  name: "MODE",
  handler: modeHandler,
  minArgs: 1,
  maxArgs: MAX_AGGREGATE_ARGS,
  description: "Returns the most frequently occurring value in a range",
  examples: ["MODE(A1:A10)", "MODE(B2:B20)"],
  category: "Statistical",
});

functionRegistry.register({
  name: "STDEV",
  handler: stdevHandler,
  minArgs: 1,
  maxArgs: MAX_AGGREGATE_ARGS,
  description: "Returns the standard deviation of numbers in a range",
  examples: ["STDEV(A1:A10)", "STDEV(B2:B20)"],
  category: "Statistical",
});

functionRegistry.register({
  name: "VAR",
  handler: varHandler,
  minArgs: 1,
  maxArgs: MAX_AGGREGATE_ARGS,
  description: "Returns the variance of numbers in a range",
  examples: ["VAR(A1:A10)", "VAR(B2:B20)"],
  category: "Statistical",
});

functionRegistry.register({
  name: "COUNTA",
  handler: countaHandler,
  minArgs: 1,
  maxArgs: MAX_AGGREGATE_ARGS,
  description: "Counts the number of non-empty cells in a range",
  examples: ["COUNTA(A1:A10)", "COUNTA(B2:B20)"],
  category: "Statistical",
});

functionRegistry.register({
  name: "COUNTIF",
  handler: countifHandler,
  minArgs: 2,
  maxArgs: 2,
  description: "Counts cells in a range that match a criteria",
  examples: ['COUNTIF(A1:A10, ">5")', 'COUNTIF(B1:B10, "Yes")'],
  category: "Statistical",
});

functionRegistry.register({
  name: "SUMIF",
  handler: sumifHandler,
  minArgs: 2,
  maxArgs: 3,
  description: "Sums cells in a range that match a criteria",
  examples: ['SUMIF(A1:A10, ">5")', 'SUMIF(A1:A10, ">5", B1:B10)'],
  category: "Statistical",
});

functionRegistry.register({
  name: "AVERAGEIF",
  handler: averageifHandler,
  minArgs: 2,
  maxArgs: 3,
  description: "Averages cells in a range that match a criteria",
  examples: ['AVERAGEIF(A1:A10, ">5")', 'AVERAGEIF(A1:A10, ">5", B1:B10)'],
  category: "Statistical",
});
