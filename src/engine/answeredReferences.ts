/**
 * The reference a choosing call, a LET or a lookup answers, read where a formula reads that reference
 * rather than its value.
 */
import { outcomeOf, tableOutcomeOf } from "./operandOutcomes";
import { functionRegistry, answersChosenArgument, answersTable } from "./registry";
import type { FormulaValue } from "./types";
import { type ArrayOperand } from "./arrayExpression";
import { isSoleRangeReference, isSoleReference } from "./spillCandidate";
import { stripOuterParens } from "./outerParens";
import { isSpreadsheetErrorValue, spreadsheetError } from "./spreadsheet-errors";
import { DEFERRED_CALL } from "./boundNames";
import { callParts, letWrittenInPlace } from "./unionCalls";
import type { ReferenceOf } from "./referenceOf";
import { alikeReferenceOf, drawnChoiceInPlace, referenceNamedBy } from "./functions/chosenArgument";
import { calledNames } from "./answersAlike";
import { handsDrawWithoutReference } from "./drawnChoiceText";
import { blankedLiterals } from "./percentOperator";
import { blankChosen, letEvaluatesAlike, soleCell } from "./blankChoice";
import { mayNameReference, namesMissingSheet } from "./rangeArguments";
import { type BlankAnswer } from "./arrayEvaluation";
import type { EvaluatorContext } from "./evaluatorContext";
import { withoutGroupingBrackets } from "./bracketedReference";
import { takesArgumentCount } from "./functionArity";
import { isFormulaError } from "./formulaError";
import type { PassingReader } from "./passedReference";
import { parseFunctionArgs } from "./expressionText";
import { slicesWrittenRange } from "./ownCellReach";
import { readsArgumentWhenNeeded } from "./pieceByPieceCalls";

/** The empty cell the choosing call `text` answers, as its reference, or null (blankChoice.ts). */
function blankChosenBy(text: string, context: EvaluatorContext): string | null {
  const isCellEmpty = context.isCellEmpty;
  // A draw handed by name is decided once where it is read (`drawnChoiceInPlace`), never ahead of that reading.
  if (!isCellEmpty || handsDrawWithoutReference(text, (name) => functionRegistry.isBuiltIn(name))) return null;
  const cell = blankChosen(text, {
    evaluate: (part) => outcomeOf(part, context),
    isCellEmpty,
    isBuiltIn: (name) => functionRegistry.isBuiltIn(name),
    mayAnswerTable: answersTable,
    referenceOf: boundReferenceOf(context),
  });
  // The call's own checks (its argument count) still decide: one that fails answers its error. Evaluating
  // it reads nothing new, as its deciding arguments answer alike and the cell it chooses is a reference.
  return cell !== null && !isSpreadsheetErrorValue(outcomeOf(text, context)) ? cell : null;
}

// What a value a LET binds is written as while only the reference its calculation answers is looked for.
const STAND_IN = (): FormulaValue => 0;

/** The reference a call a LET binds answers (`INDEX(A1:A5,3)` → `A3`), as LET's handler binds it. */
const boundReferenceOf = (context: EvaluatorContext): ReferenceOf => alikeReferenceOf({ ...context, functionName: "LET" });

/** The reference a call answers where a formula reads the reference itself (OFFSET's), followed as ISREF follows it. */
const calledReferenceOf =
  (context: EvaluatorContext): ReferenceOf =>
  (text) =>
    referenceNamedBy(text, { ...context, functionName: "OFFSET" });

/** The range the LET call `text` answers, through LETs nested in its calculation, its values written in
 *  by `evaluate` and its calls answering a reference by `referenceOf`; or null. */
function letRange(text: string, evaluate: (text: string) => FormulaValue, referenceOf?: ReferenceOf): string | null {
  const written = letWrittenInPlace(text, evaluate, { mayAnswerTable: answersTable, referenceOf });
  if (written === null) return null;
  const inner = stripOuterParens(written);
  return isSoleRangeReference(inner) ? inner : letRange(inner, evaluate, referenceOf);
}

/** The range the LET call `text` answers, written in place (`LET(x,A1:C1,x)` → `A1:C1`), or null. Its
 *  values are evaluated only when the calculation, written with stand-ins for them, is a range. */
function letRangeBy(text: string, context: EvaluatorContext): string | null {
  const call = callParts(text);
  if (call?.name !== "LET" || !letEvaluatesAlike(text, call.args, (name) => functionRegistry.isBuiltIn(name))) return null;
  const referenceOf = boundReferenceOf(context);
  return letRange(text, STAND_IN, referenceOf) === null ? null : letRange(text, (part) => outcomeOf(part, context), referenceOf);
}

/** What `text` answers with its shape kept (a table of one cell stays a table), any failure as its error
 *  value, as `tableOutcomeOf` reads one. */
function shapeKeptOutcomeOf(text: string, context: EvaluatorContext): FormulaValue {
  if (!context.evaluateTable) return tableOutcomeOf(text, context);
  try {
    return context.evaluateTable(text);
  } catch (failure) {
    return isFormulaError(failure) ? spreadsheetError(failure.display) : spreadsheetError("#ERROR!");
  }
}

/** Whether LET takes `count` arguments, as it is registered. */
function takesLetArguments(count: number): boolean {
  const definition = functionRegistry.get("LET");
  return definition !== undefined && takesArgumentCount(definition, count);
}

/** How an IFERROR, IFNA or LET beside a range operator is read in `context` (passedReference.ts). */
const passingReader = (context: EvaluatorContext): PassingReader => ({
  evaluateKeepingTables: (text) => shapeKeptOutcomeOf(text, context),
  takesLetArguments,
  namesMissingSheet: (text) => namesMissingSheet(text, context.sheetNames),
});

// Calls answering a reference they pick or name. OFFSET and INDIRECT reach here only in a formula resolved
// piece by piece (referenceCalls.ts), where they still hand over the reference rather than its values.
const LOOKUP_CALL = /^(?:INDEX|XLOOKUP|OFFSET|INDIRECT)\s*\(/i;
// The functions answering a reference they pick or choose (blankChoice.ts).
const REFERENCE_ANSWERING: ReadonlySet<string> = new Set(["INDEX", "XLOOKUP", "IF", "IFS", "CHOOSE", "SWITCH", "IFERROR", "IFNA"]);

/** For a function answering a reference, taken element by element, whether an element answers a reference
 *  to a blank cell, which stays a blank element (`COUNT(XLOOKUP(SEQUENCE(3),D1:D3,E1:E3))` skips it); none
 *  for any other function. */
function blankAnswerFor(name: string, context: EvaluatorContext): BlankAnswer | undefined {
  const isCellEmpty = context.isCellEmpty;
  if (!REFERENCE_ANSWERING.has(name) || !isCellEmpty) return undefined;
  return (element) => {
    const reference = chosenReferenceBy(element, context);
    return reference !== null && soleCell(reference) !== null && isCellEmpty(reference);
  };
}

/** The cell or range a choosing call or LET answers (`COUNTA(IF(TRUE,A1:A3))` reads A1:A3),
 *  as #493 follows it for ROW and ISREF; null for any other text, a union and an error. */
function chosenReferenceBy(text: string, context: EvaluatorContext): string | null {
  const call = callParts(text);
  if (call === null ? !LOOKUP_CALL.test(text.trim()) : !call.args.some(mayNameReference)) return null;
  const reference = boundReferenceOf(context)(text);
  return reference === null || !isSoleReference(reference) ? null : reference;
}

/** The reference a TAKE or DROP call keeps (`SLOPE(TAKE(A1:A4,4),…)` reads A1:A4), when `slicesWrittenRange` lets
 *  it be handed over; null for anything else. */
function slicedReferenceBy(text: string, context: EvaluatorContext): string | null {
  if (!slicesWrittenRange(text, { cell: context.currentCell, sheet: context.currentSheet })) return null;
  const reference = boundReferenceOf(context)(text);
  return reference === null || !isSoleReference(reference) ? null : reference;
}

/** The reference the call `text` answers that reads otherwise than its value: an empty cell a choosing
 *  call, a LET or an INDEX call answers, or a cell or range a choosing call or LET answers; null for
 *  anything else. */
const referenceAnsweredBy = (text: string, context: EvaluatorContext): string | null =>
  blankChosenBy(text, context) ?? letRangeBy(text, context) ?? chosenReferenceBy(text, context);

/** `formula` with each call among its array operands that answers such a reference (`LET(x,D1,x)&"!"`)
 *  written as the reference, read as it is; a call that is the whole formula stays, as a cell showing
 *  it shows 0 for an empty cell. */
function referencedOperands(formula: string, operands: ArrayOperand[], context: EvaluatorContext): string {
  const decided = operandsDecidedInOrder(formula, operands, context);
  // A union's areas are told apart before its operands are read, so a slice in one stays as written there.
  const inList = writesList(formula);
  return operands.reduceRight((text, { kind, start, end }) => {
    const whole = start === 0 && end === formula.length;
    const chosen = decided.get(start);
    const operand = chosen ?? formula.slice(start, end);
    const reference = kind !== "call" || whole ? null : (referenceAnsweredBy(operand, context) ?? (inList ? null : slicedReferenceBy(operand, context)));
    const written = reference ?? (chosen === undefined ? null : `(${chosen})`);
    return written === null ? text : text.slice(0, start) + written + text.slice(end);
  }, formula);
}

/** What each call operand that is a drawn choice (`drawnChoiceInPlace`) chose, by its start, decided left to right
 *  while nothing before it in the formula calls anything, so deciding it first keeps every draw in its order. */
function operandsDecidedInOrder(formula: string, operands: ArrayOperand[], context: EvaluatorContext): Map<number, string> {
  const decided = new Map<number, string>();
  const state = { from: 0, inOrder: true };
  operands.forEach(({ kind, start, end, text }) => {
    if (!state.inOrder || kind !== "call" || (start === 0 && end === formula.length)) return;
    const chosen = callsNothing(formula.slice(state.from, start)) ? drawnChoiceInPlace(text, context) : null;
    if (chosen !== null) decided.set(start, chosen);
    state.inOrder = callsNothing(chosen ?? formula.slice(state.from, end));
    state.from = end;
  });
  return decided;
}

/** Whether `formula` is a bracketed list of more than one part (`(TAKE(A1:A2,1),A3)`), as a union is written. */
const writesList = (formula: string): boolean => {
  const written = formula.trim();
  const inner = stripOuterParens(written);
  return inner !== written && parseFunctionArgs(inner).length > 1;
};

// These evaluate an argument only when they need it, so one is never evaluated ahead for them.
const READS_ARGUMENTS_WHEN_NEEDED = new Set(["LET", "LAMBDA", DEFERRED_CALL]);

/** A function's arguments, a choosing call that answers a reference handed over as that reference, as
 *  Excel hands it (`LEN(IF(TRUE,D1))` reads D1 as written, `COUNTIF(IF(TRUE,A1),">0")` reads A1). */
function argumentsAsReferences(name: string, args: string[], context: EvaluatorContext): string[] {
  if (answersChosenArgument(name) || READS_ARGUMENTS_WHEN_NEEDED.has(name)) return args;
  return argumentsDecidedInOrder(name, args.map(withoutGroupingBrackets), context).map(
    (arg, place) => referenceAnsweredBy(arg, context) ?? slicedArgument(name, place, arg, context) ?? arg,
  );
}

/** A slice at `place` handed over as its reference, unless the function reads that place only when it needs it. */
function slicedArgument(name: string, place: number, arg: string, context: EvaluatorContext): string | null {
  return readsArgumentWhenNeeded(name, place) ? null : slicedReferenceBy(arg, context);
}

/** Each argument that is a drawn choice (`drawnChoiceInPlace`) written as what it chose, decided left to right while
 *  no argument before it calls anything, so deciding it ahead of the call keeps every draw in its order; one `name`
 *  reads only when it needs it is left to that reading, and so is everything after it. */
function argumentsDecidedInOrder(name: string, args: string[], context: EvaluatorContext): string[] {
  const state = { inOrder: true };
  return args.map((arg, place) => {
    if (!state.inOrder) return arg;
    const chosen = readsArgumentWhenNeeded(name, place) ? null : drawnChoiceInPlace(arg, context);
    state.inOrder = !readsArgumentWhenNeeded(name, place) && callsNothing(chosen ?? arg);
    return chosen ?? arg;
  });
}

const callsNothing = (text: string): boolean => calledNames(blankedLiterals(text)).length === 0;

export { argumentsAsReferences, blankAnswerFor, blankChosenBy, boundReferenceOf, calledReferenceOf, passingReader, referencedOperands };
