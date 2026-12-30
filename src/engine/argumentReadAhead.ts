/**
 * Arguments read before a call runs: the error an argument is, a logical refused by a ToolPak function,
 * and the values read ahead so the call does not evaluate them again.
 */
import { boundReferenceOf } from "./answeredReferences";
import { callsOnlyPureFunctions, keptKey, readKeeping, type DrawnKeys, type RangePlaceReads } from "./computedRangeReads";
import { randomCallsMade } from "./randomCalls";
import { operandErrorCode, readOutcome, tableOutcomeOf } from "./operandOutcomes";
import { answersTable, functionRegistry, isRangeWithNonReferenceText } from "./registry";
import { alikeBesideDraws, type SettlingTests } from "./rangeErrorReads";
import type { CellValue, FormulaValue } from "./types";
import { isSoleRangeReference, isSoleReference } from "./spillCandidate";
import { isToolPakFunction } from "./emptyArgumentRefusal";
import { refusesLogicalArgument, takesArrayAt, type ArgumentReading } from "./toolpakLogicalRefusal";
import { errorFreeArrayConstant } from "./errorFreeArrayConstant";
import { propagatedError, isFormulaError, type FormulaError } from "./formulaError";
import { isSpreadsheetErrorValue, spreadsheetError, type SpreadsheetErrorCode } from "./spreadsheet-errors";
import { evaluatesAlike } from "./answersAlike";
import { holdsOffsetOfCalculation } from "./referenceCalls";
import { type RangeReading } from "./rangeArguments";
import { endsAtValueCall } from "./valueCallRangeEnd";
import { sheetNameMatching } from "./sheetNames";
import { namesSheetsPlainly } from "./readSheetQualifier";
import { withoutOneValueFolds } from "./oneValueFolds";
import { holdsChoiceHandingDraw } from "./drawnChoiceText";
import type { EvaluatorContext } from "./evaluatorContext";

/** The error the argument `arg` is, read as one value, if any. */
/** What a call refusing an argument written empty raises: an error an earlier argument is, read left
 *  to right as Excel reads them, or #N/A. A table is not an error (`=LCM({1,2},)`). */
function emptyArgumentError(earlierArgs: string[], context: EvaluatorContext): FormulaError {
  const earlierError = earlierArgs.reduce<SpreadsheetErrorCode | null>(
    (found, arg) => found ?? operandErrorCode(arg, tableOutcomeOf(arg, context), context),
    null,
  );
  return propagatedError(earlierError ?? "#N/A");
}

function errorOfArgument(arg: string, context: EvaluatorContext): SpreadsheetErrorCode | undefined {
  try {
    const value = context.evaluateFormula(arg);
    return isSpreadsheetErrorValue(value) ? value.code : undefined;
  } catch (failure) {
    if (isFormulaError(failure)) return failure.display;
    throw failure;
  }
}

/** `text`'s value, kept in `values` when it is no error or table, drew nothing and names only pure functions. */
function keptWhenPure(text: string, context: EvaluatorContext, values: Map<string, FormulaValue>): CellValue {
  const drawsBefore = randomCallsMade(context.currentCell);
  const value = context.evaluateFormula(text);
  const pure = randomCallsMade(context.currentCell) === drawsBefore && callsOnlyPureFunctions(text) && !answersTable(text);
  if (pure && !isSpreadsheetErrorValue(value)) values.set(keptKey(text), value);
  return value;
}

/** The values of arguments read ahead of a call, by their text, so the call does not evaluate them again. */
type ReadAhead = Map<string, CellValue>;

/** `errorOfArgument` for the checks ahead of a call: an argument answering alike again is evaluated once, a value
 *  that is no error, drew nothing and names only pure functions kept in `values` under its key for the call's own
 *  reading (a table is left to the call). */
function errorReadOnce(context: EvaluatorContext, values: Map<string, FormulaValue>): (arg: string) => SpreadsheetErrorCode | undefined {
  const found = new Map<string, SpreadsheetErrorCode | undefined>();
  const reading = { ...context, evaluateFormula: (text: string) => keptWhenPure(text, context, values) };
  return (arg) => {
    const key = keptKey(arg);
    if (!evaluatesAlike(key, (name) => functionRegistry.isBuiltIn(name))) return errorOfArgument(arg, context);
    if (!found.has(key)) found.set(key, errorOfArgument(arg, reading));
    return found.get(key);
  };
}

const LOGICAL_LITERAL = /^\s*(TRUE|FALSE)\s*$/i;

/** Whether an argument is read ahead: not a range of cells, nor one that may answer otherwise when
 *  evaluated again (a draw) unless the call keeps its value for its own reading (`drawnArgumentKeys`); in a
 *  place taking an array, only one cell or a logical written there, since anything else may be a whole array
 *  computed for nothing. */
const readsAhead = (arg: string, arrayPlace: boolean, drawnKeys: DrawnKeys): boolean =>
  !isSoleRangeReference(arg) &&
  (evaluatesAlike(arg, (name) => functionRegistry.isBuiltIn(name)) || drawnKeys.has(keptKey(arg))) &&
  (!arrayPlace || isSoleReference(arg) || LOGICAL_LITERAL.test(arg));

/** An argument's value read ahead of the call, or undefined when it is not read. An array constant
 *  holding no error, in a place taking an array, is read as its rows: it is not the error answered first. */
function argumentReading(arg: string, arrayPlace: boolean, context: EvaluatorContext, readAhead: ReadAhead, drawnKeys: DrawnKeys): ArgumentReading {
  if (!readsAhead(arg, arrayPlace, drawnKeys)) return arrayPlace ? errorFreeArrayConstant(arg) : undefined;
  try {
    const value = context.evaluateFormula(arg);
    readAhead.set(arg.trim(), value);
    return value;
  } catch (failure) {
    if (isFormulaError(failure)) return spreadsheetError(failure.display);
    throw failure;
  }
}

/** Whether an Analysis ToolPak function answers #VALUE! for a logical among its arguments. A drawing argument is
 *  read through `context`, which keeps it under `drawnKeys` for the call. */
const refusesLogicalAhead = (name: string, args: readonly string[], context: EvaluatorContext, readAhead: ReadAhead, drawnKeys: DrawnKeys): boolean =>
  isToolPakFunction(name) &&
  refusesLogicalArgument(name, args.length, (place) => argumentReading(args[place] ?? "", takesArrayAt(name, place), context, readAhead, drawnKeys));

/** `evaluate`, answering an argument read ahead with the value it was read as. */
const readAheadFirst =
  (readAhead: ReadAhead, evaluate: (formula: string) => CellValue) =>
  (formula: string): CellValue => {
    const known = readAhead.get(formula.trim());
    return known === undefined ? evaluate(formula) : known;
  };

/** How a range read ahead is calculated: kept with its blank elements where the context can keep them. */
const rangeReader = (context: EvaluatorContext): ((text: string) => FormulaValue) =>
  context.evaluateValue ? (context.evaluateKeepingBlanks ?? context.evaluateValue) : context.evaluateFormula;

/** `read`, answering a value kept in `values` first and keeping there a value the call may reuse; each value it reads
 *  anew is noted in `noted` too, kept or not, with whether reading it drew (outside a cell no draw is counted, so it may). */
const keepingIn =
  (values: Map<string, FormulaValue>, context: EvaluatorContext, read: (arg: string) => FormulaValue, noted?: RangePlaceReads) =>
  (arg: string): FormulaValue => {
    const key = keptKey(arg);
    const kept = values.get(key);
    if (kept !== undefined) return kept;
    const cell = context.currentCell;
    const drawsBefore = randomCallsMade(cell);
    const value = readKeeping(arg, read, cell, (keeping) => values.set(key, keeping));
    const drew = cell === undefined || randomCallsMade(cell) !== drawsBefore;
    noted?.set(key, [...(noted.get(key) ?? []), { value, drew }]);
    return value;
  };

/** How a range place's argument is read for the error it is: it is evaluated ahead only when it answers
 *  alike again, as a LET's binding is (a draw evaluated twice shifts the formula's draws), and when the
 *  reference it may name is known ahead (an OFFSET of a calculation's reference is not). A choice handing a draw to a
 *  helper draws as one calling it does, so it is not read ahead either. */
const rangeReadingOf = (context: EvaluatorContext, values: Map<string, FormulaValue>, noted?: RangePlaceReads): RangeReading => ({
  referenceOf: boundReferenceOf(context),
  decidedAhead: (arg) =>
    evaluatesAlike(arg, (name) => functionRegistry.isBuiltIn(name)) &&
    !holdsOffsetOfCalculation(arg) &&
    !holdsChoiceHandingDraw(arg, (name) => functionRegistry.isBuiltIn(name)),
  endsAtValue: (arg) => endsAtValueCall(arg, (name) => functionRegistry.isBuiltIn(name)),
  evaluate: keepingIn(values, context, (arg) => readOutcome(arg, rangeReader(context)), noted),
  sheetNames: context.sheetNames,
});

/** What settling a drawing range argument asks of a call's range reading (rangeErrorReads.ts). */
const settlingTests = (reading: RangeReading): SettlingTests => ({
  decidedAhead: reading.decidedAhead,
  decidedBesideDraws: (arg) => alikeBesideDraws(arg, (name) => functionRegistry.isBuiltIn(name)) && !holdsOffsetOfCalculation(arg),
  answersTable: (arg) => answersTable(holdsChoiceHandingDraw(arg, (name) => functionRegistry.isBuiltIn(name)) ? withoutOneValueFolds(arg) : arg),
  isRangeChain: isRangeWithNonReferenceText,
  namesUnknownSheet: (inner) =>
    !namesSheetsPlainly(inner, (sheet) => reading.sheetNames !== undefined && sheetNameMatching(reading.sheetNames, sheet) !== null),
});

/** `read`, a formula error answered as the error it is; any other failure is thrown, for the calculator to report. */
function formulaErrorAsValue(arg: string, read: (arg: string) => FormulaValue): FormulaValue {
  try {
    return read(arg);
  } catch (failure) {
    if (isFormulaError(failure)) return spreadsheetError(failure.display);
    throw failure;
  }
}

/** How the reference-call resolution reads the range of a TRIMRANGE call that is the whole formula, for its error,
 *  keeping its value in `values` for the call's own reading. */
const resolutionRangeRead = (context: EvaluatorContext, values: Map<string, FormulaValue>): ((arg: string) => FormulaValue) =>
  keepingIn(values, context, (arg) => formulaErrorAsValue(arg, rangeReader(context)));

export {
  type ReadAhead,
  emptyArgumentError,
  errorOfArgument,
  rangeReadingOf,
  readAheadFirst,
  refusesLogicalAhead,
  resolutionRangeRead,
  settlingTests,
  errorReadOnce,
};
