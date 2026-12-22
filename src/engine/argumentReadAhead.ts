/**
 * Arguments read before a call runs: the error an argument is, a logical refused by a ToolPak function,
 * and the values read ahead so the call does not evaluate them again.
 */
import { boundReferenceOf } from "./answeredReferences";
import { keepsValue, keptKey } from "./computedRangeReads";
import { randomCallsMade } from "./randomCalls";
import { operandErrorCode, readOutcome, tableOutcomeOf } from "./operandOutcomes";
import { categoryOf, functionRegistry } from "./registry";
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

/** The values of arguments read ahead of a call, by their text, so the call does not evaluate them again. */
type ReadAhead = Map<string, CellValue>;

const LOGICAL_LITERAL = /^\s*(TRUE|FALSE)\s*$/i;

/** Whether an argument is read ahead: not a range of cells, nor one that may answer otherwise when
 *  evaluated again (a draw); in a place taking an array, only one cell or a logical written there,
 *  since anything else may be a whole array computed for nothing. */
const readsAhead = (arg: string, arrayPlace: boolean): boolean =>
  !isSoleRangeReference(arg) &&
  evaluatesAlike(arg, (name) => functionRegistry.isBuiltIn(name)) &&
  (!arrayPlace || isSoleReference(arg) || LOGICAL_LITERAL.test(arg));

/** An argument's value read ahead of the call, or undefined when it is not read. An array constant
 *  holding no error, in a place taking an array, is read as its rows: it is not the error answered first. */
function argumentReading(arg: string, arrayPlace: boolean, context: EvaluatorContext, readAhead: ReadAhead): ArgumentReading {
  if (!readsAhead(arg, arrayPlace)) return arrayPlace ? errorFreeArrayConstant(arg) : undefined;
  try {
    const value = context.evaluateFormula(arg);
    readAhead.set(arg.trim(), value);
    return value;
  } catch (failure) {
    if (isFormulaError(failure)) return spreadsheetError(failure.display);
    throw failure;
  }
}

/** Whether an Analysis ToolPak function answers #VALUE! for a logical among its arguments. */
const refusesLogicalAhead = (name: string, args: readonly string[], context: EvaluatorContext, readAhead: ReadAhead): boolean =>
  isToolPakFunction(name) &&
  refusesLogicalArgument(name, args.length, (place) => argumentReading(args[place] ?? "", takesArrayAt(name, place), context, readAhead));

/** `evaluate`, answering an argument read ahead with the value it was read as. */
const readAheadFirst =
  (readAhead: ReadAhead, evaluate: (formula: string) => CellValue) =>
  (formula: string): CellValue => {
    const known = readAhead.get(formula.trim());
    return known === undefined ? evaluate(formula) : known;
  };

/** How a range place's argument is read for the error it is: it is evaluated ahead only when it answers
 *  alike again, as a LET's binding is (a draw evaluated twice shifts the formula's draws), and when the
 *  reference it may name is known ahead (an OFFSET of a calculation's reference is not). */
/** Whether a call's value may be kept: a built-in function that reads no formula text from cells, as a database
 *  function's computed criteria do (a criteria cell may draw a chart). */
const keptCall = (name: string): boolean => {
  const definition = functionRegistry.isBuiltIn(name) ? functionRegistry.get(name) : undefined;
  return definition !== undefined && categoryOf(definition) !== "Database";
};

const rangeReadingOf = (context: EvaluatorContext, values: Map<string, FormulaValue>): RangeReading => ({
  referenceOf: boundReferenceOf(context),
  decidedAhead: (arg) => evaluatesAlike(arg, (name) => functionRegistry.isBuiltIn(name)) && !holdsOffsetOfCalculation(arg),
  evaluate: (arg) => {
    const known = values.get(keptKey(arg));
    if (known !== undefined) return known;
    const read = context.evaluateValue ? (context.evaluateKeepingBlanks ?? context.evaluateValue) : context.evaluateFormula;
    const drawsBefore = randomCallsMade(context.currentCell);
    const value = readOutcome(arg, read);
    const drewNothing = randomCallsMade(context.currentCell) === drawsBefore;
    if (!isSpreadsheetErrorValue(value) && drewNothing && keepsValue(arg, keptCall)) values.set(keptKey(arg), value);
    return value;
  },
  sheetNames: context.sheetNames,
});

export { type ReadAhead, emptyArgumentError, errorOfArgument, rangeReadingOf, readAheadFirst, refusesLogicalAhead };
