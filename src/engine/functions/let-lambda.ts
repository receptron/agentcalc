/**
 * LET, LAMBDA, MAP, BYROW, BYCOL, REDUCE, SCAN and MAKEARRAY. A name stands for its value by being written into the
 * formula in its place (nameBinding.ts): a reference as the reference, so `ROW(x)` and a blank cell
 * still read as they do, and any other value as a call, `LET.VALUE(n)`, that answers the value held
 * for it — so text, an error and a table come back exactly as they were, with nothing re-read.
 */

import { isWrittenEmpty } from "../emptyArgumentNumber";
import { FUNCTION_NAME_SOURCE } from "../functionName";
import { fitsInSheet, isCellArray, normalizedValue } from "../cellArray";
import { parseRangeBounds } from "../formulaRefs";
import { isFormulaError } from "../formulaError";
import { bareName, hasInvalidParameter, isAcceptedLetBinding, parseLambda, substituteName, substituteNames, type Binding, type Lambda } from "../nameBinding";
import { CALLED_VALUE, DEFERRED_CALL, HELD_VALUE, matchesCellReference, OMITTED_ARGUMENT } from "../boundNames";
import { acceptsArgumentCount, isOmittedText, isValidParameter } from "../lambdaParameters";
import { indexToColumn } from "../parser";
import { takesArgumentCount } from "../functionArity";
import {
  CALL_NAMES,
  functionRegistry,
  isFunctionValueName,
  numberArgument,
  requiredArg,
  tooFewArgumentsError,
  type FunctionContext,
  type FunctionHandler,
} from "../registry";
import { isSoleRangeReference, isSoleReference } from "../spillCandidate";
import { unionPieces } from "../referenceAreas";
import { writesUnion } from "../unionArguments";
import { unionAnsweredBy } from "../unionCalls";
import { answersAsWritten, drawnChoiceParts } from "../drawnChoiceDecider";
import { drawnCatcherParts, type DrawnCatcher } from "../drawnCatcher";
import { mayAnswerUnion } from "../unionReach";
import { recursionLimit } from "../recursionLimit";
import { alikeReferenceOf } from "./chosenArgument";
import { initialReference } from "./accumulatorStart";
import {
  CALC_ERROR,
  isSpreadsheetError,
  isSpreadsheetErrorValue,
  NA_ERROR,
  NAME_ERROR,
  REF_ERROR,
  spreadsheetError,
  VALUE_ERROR,
  type SpreadsheetError,
} from "../spreadsheet-errors";
import type { CellArray, CellValue, FormulaValue } from "../types";
import { alignedIndex, arrayOperands, combinedShape } from "../arrayExpression";
import { refusedOversizedTable } from "../hugeTableAnswer";
import { LAYOUT_REFUSAL } from "../layoutRefusal";
import { layoutRefusalsHere } from "../layoutRefusalsMet";
import { soleErrorOf } from "./soleError";
import { choosesCallables } from "../functionValues";
import { stripOuterParens } from "../outerParens";
import { emptyValueText } from "../letEmptyValue";
import { decisionSpans, withDecisionsHeld } from "../heldDecisions";
import { decisionReader } from "../decisionReader";
import { mayHoldDecisions, mayHoldLetDecisions } from "../heldDecisionVeto";
import { isOneValueHold, markOneValueHold, releaseOneValueHold, withOneValueHoldsWritten } from "../oneValueHolds";
import { blankedLiterals } from "../percentOperator";
import { isHeldReference } from "../heldReferenceText";
import { resolvedHeldReference } from "../heldReferenceResolution";
import { isWholeOffset, namesDrawOrLet } from "../drawingArgument";
import { EVALUATOR_QUOTES } from "../stringLiterals";
import { committedOccurrence, releaseOccurrence, reserveReference, type ReferenceResolver } from "../heldOccurrences";
import { heldOccurrences } from "../filterOccurrences";
import { withOccurrencesHeld } from "../occurrencesHeld";

const HELD_VALUE_CALL = /^\s*LET\.VALUE\(\s*(\d+)\s*\)\s*$/i;

/** Whether `text` is nothing but the call a name bound to a value is written as. */
export const isHeldValueCall = (text: string): boolean => HELD_VALUE_CALL.test(text);

/** Whether `text` is the call standing for a held table, one cell included: a name bound to an array. */
export const holdsTable = (text: string): boolean => {
  const number = HELD_VALUE_CALL.exec(text)?.[1];
  return number !== undefined && isCellArray(heldValues.get(Number(number)) ?? null);
};

// The values names stand for while a LET, LAMBDA call or MAP is being calculated, by number. A number
// is never used twice, so a formula text holding one can only ever mean that value.
const heldValues = new Map<number, FormulaValue>();
const nextNumber = { value: 0 };

/** Whether `call` stands for a held value that is one cell and no error. */
const isHeldScalar = (call: string): boolean => {
  const value = heldValues.get(Number(HELD_VALUE_CALL.exec(call)?.[1]));
  return value !== undefined && !isCellArray(value) && !isSpreadsheetErrorValue(value);
};

/** The calls a calculation wrote for its values, released when it is done. */
export type Holdings = number[];

/** Whether `written`, which evaluated to `value`, answers one value where it is written (oneValueHolds.ts): a held value
 *  standing in it alone must be one so marked. */
const writesOneValue = (written: string, value: FormulaValue): boolean =>
  !isCellArray(value) && arrayOperands(written, CALL_NAMES).every(({ text }) => isOneValueHold(text));

/** A number never used before, kept by `holdings`. */
function reservedNumber(holdings: Holdings): number {
  nextNumber.value += 1;
  holdings.push(nextNumber.value);
  return nextNumber.value;
}

/** The text standing for `value`, which `written` evaluated to when known, while `holdings` are kept. */
function hold(value: FormulaValue, holdings: Holdings, written?: string): string {
  return heldText(value, holdings, written !== undefined && writesOneValue(written, value));
}

/** The text standing for `value` while `holdings` are kept, marked as answering one value where `oneValue`. */
function heldText(value: FormulaValue, holdings: Holdings, oneValue: boolean): string {
  const number = reservedNumber(holdings);
  heldValues.set(number, value);
  if (oneValue) markOneValueHold(number);
  return `${HELD_VALUE}(${number})`;
}

/** `calculate`'s answer, the values it held released afterwards. */
function withHoldings<T>(calculate: (holdings: Holdings) => T): T {
  const holdings: Holdings = [];
  try {
    return calculate(holdings);
  } finally {
    releaseHoldings(holdings);
  }
}

/** Releases the values held in `holdings`. */
export function releaseHoldings(holdings: Holdings): void {
  holdings.forEach((number) => {
    heldValues.delete(number);
    releaseOneValueHold(number);
    releaseOccurrence(number);
  });
}

/** A way to hold a value as `withHoldingScope` gives one, its values kept in `holdings` until `releaseHoldings`. */
export const holderIn =
  (holdings: Holdings) =>
  (value: FormulaValue, written?: string): string =>
    hold(value, holdings, written);

/** `calculate`'s answer given a way to hold a value as the text standing for it, each value held released after. */
export const withHoldingScope = (calculate: (holdValue: (value: FormulaValue, written?: string) => string) => FormulaValue): FormulaValue =>
  withHoldings((holdings) => calculate(holderIn(holdings)));

/** `calculate`'s answer given a way to hold a reference unread (heldOccurrences.ts), each released after. */
export const withReferenceHoldings = <T>(calculate: (reserve: (resolve: ReferenceResolver) => string) => T): T =>
  withHoldings((holdings) => calculate((resolve) => reserveReference(reservedNumber(holdings), resolve)));

// LET.VALUE(n): the value held as n, or #REF! once it is released (or for a number never held). LET.VALUE(-n), a
// reference held unread, is read here as its reference's value: being evaluated is its first read.
const heldValueHandler: FunctionHandler = (args, context) => {
  const number = Number(requiredArg(context, args, 0));
  return number < 0 ? shapedValueOf(committedOccurrence(-number), context) : (heldValues.get(number) ?? REF_ERROR);
};

/** What `read` answers for `text` evaluated whole, the drawing fallbacks of its FILTER or XLOOKUP calls held unread
 *  (filterOccurrences.ts) for the length of that read, each drawn only if read; null where it holds none. */
function readWithFallbacksHeld<T>(text: string, context: FunctionContext, read: (held: string) => T): T | null {
  const occurrences = heldOccurrences(text, isHeldScalar);
  if (occurrences.length === 0) return null;
  return withHoldings((values) =>
    withReferenceHoldings((reserve) =>
      read(withOccurrencesHeld(text, occurrences, { hold: (value, written) => hold(value, values, written), reserve }, context.evaluatorContext ?? context)),
    ),
  );
}

/** A formula's value, a failure being its error. */
function valueOf(formula: string, context: FunctionContext): FormulaValue {
  try {
    return context.evaluateValue ? context.evaluateValue(formula) : context.evaluateFormula(formula);
  } catch (failure) {
    if (isFormulaError(failure)) return spreadsheetError(failure.display);
    throw failure;
  }
}

/** A formula's value as `valueOf` reads it, an array's blank elements kept (blankElement.ts), so a LAMBDA
 *  answering one passes it on as LET does. */
function blankKeepingValueOf(formula: string, context: FunctionContext): FormulaValue {
  const evaluate = context.evaluateKeepingBlanks ?? context.evaluateValue;
  return valueOf(formula, { ...context, evaluateValue: evaluate });
}

/** A formula's value as `valueOf` reads it, except that a one-cell array stays a table (`{1}`, `SEQUENCE(1)`),
 *  so a name bound to one, or a LET answering one, is still an array where its shape is asked for; and an
 *  array's blank elements are kept (blankElement.ts), so one passes through a LET as through a reference. */
export function shapedValueOf(formula: string, context: FunctionContext): FormulaValue {
  const evaluateTable = context.evaluateTableKeepingBlanks ?? context.evaluateTable;
  return evaluateTable ? valueOf(formula, { ...context, evaluateValue: evaluateTable }) : valueOf(formula, context);
}

const isBuiltInName = (name: string): boolean => functionRegistry.isBuiltIn(name);
const answersUnion = (text: string): boolean => mayAnswerUnion(text, isBuiltInName);

/** What a name bound to `written` stands for: a blank when written empty, a LAMBDA, a function's
 *  name, a reference as written, or its value. */
function bindingFor(name: string, written: string, context: FunctionContext, holdings: Holdings): Binding {
  const empty = emptyValueText(written);
  if (empty !== null) return { name, text: empty };
  const lambda = parseLambda(written);
  if (lambda) return { name, lambda };
  const named = functionName(written);
  if (named !== null) return { name, text: named };
  const fallbacksHeld = heldFallbackBinding(name, written, context, holdings);
  if (fallbacksHeld !== null) return fallbacksHeld;
  const drawnChoice = drawnChoiceBinding(name, written, context, holdings);
  if (drawnChoice !== null) return drawnChoice;
  // A union stays as written, so a function reading it area by area still sees each area.
  if (isSoleReference(written) || (unionPieces(written)?.length ?? 0) > 1) return { name, text: written.trim() };
  // Any other choice among functions is bound as written below, so its decision is not drawn here.
  const decided = choosesCallables(written, isFunctionValueName) ? written : withDecisionHeld(written, context, holdings);
  // So does a union a call answers (`LET(x, IF(c, (A1,B1), A2), SUM(x))`), its condition evaluated once.
  const union = writesUnion(decided) && answersUnion(decided) ? unionAnsweredBy(decided, (text) => valueOf(text, context), answersUnion) : null;
  if (union !== null) return { name, text: union.trim() };
  const reference = boundReference(decided, context);
  if (reference !== null) return { name, text: reference };
  const drawn = drawnBinding(name, decided, context, holdings);
  if (drawn !== null) return drawn;
  // IF or CHOOSE among functions stays as written, so a call of the name calls the one chosen.
  if (choosesCallables(written, isFunctionValueName)) return { name, text: `(${written.trim()})` };
  return { name, text: hold(shapedValueOf(decided, context), holdings, decided) };
}

const CATCHER_READER = { isBuiltIn: isBuiltInName, isFunctionName: isFunctionValueName };

/** The catcher `written` is, as written, where `drawnCatcherParts` permits both it and its reading with the names
 *  `bound` written into its first argument and its fallback apart, and no name in `bound` is spelled as the catcher;
 *  null otherwise. */
function catcherAfter(written: string, bound: readonly Binding[]): DrawnCatcher | null {
  const asWritten = drawnCatcherParts(written, CATCHER_READER);
  if (asWritten === null || bound.some((binding) => binding.name.toUpperCase() === asWritten.name)) return null;
  const [first, fallback] = [substituteNames(asWritten.first, bound), substituteNames(asWritten.fallback, bound)];
  return drawnCatcherParts(`${asWritten.name}(${first},${fallback})`, CATCHER_READER) === null ? null : asWritten;
}

/** What a LET name bound to `written`, as written with the names `bound` before it, stands for (`bindingFor`), a
 *  catcher `catcherAfter` permits read as `LET(h,first,x,IFERROR(h,fallback),…)`: its first argument bound in the
 *  binding's turn as a name of its own just before it, then the catcher written as that name leaves it. */
function bindingAfter(name: string, written: string, bound: readonly Binding[], context: FunctionContext, holdings: Holdings): Binding {
  const catcher = mayHoldLetDecisions() ? catcherAfter(written, bound) : null;
  if (catcher === null) return bindingFor(name, substituteNames(written, bound), context, holdings);
  // The first argument's own name is written only where it stands, so the fallback is never read for it; the names
  // before are then written over the whole call, as over a catcher of a name bound just before it.
  const first = substituteName(name, bindingAfter(name, catcher.first, bound, context, holdings));
  return bindingFor(name, substituteNames(`${catcher.name}(${first},${catcher.fallback})`, bound), context, holdings);
}

/** What a name bound to `written` stands for when its drawing fallbacks are held (`readWithFallbacksHeld`): the one
 *  reference it answers, or its value, either read with each fallback drawn only if read; null where it holds none. */
function heldFallbackBinding(name: string, written: string, context: FunctionContext, holdings: Holdings): Binding | null {
  return readWithFallbacksHeld(written, context, (held) => ({
    name,
    text: boundReference(held, context) ?? hold(shapedValueOf(held, context), holdings, written),
  }));
}

/** `written` with the drawn decisions it reads before answering held (heldDecisions.ts), so a choice of references is
 *  decided once and binds the reference it chooses; `written` itself when it has none. */
function withDecisionHeld(written: string, context: FunctionContext, holdings: Holdings): string {
  if (!mayHoldLetDecisions()) return written;
  const reader = decisionReader(context.sheetNames);
  const holding = {
    evaluate: (text: string) => shapedValueOf(text, context),
    hold: (value: FormulaValue, written?: string) => hold(value, holdings, written),
    reference: (text: string) => boundReference(text, context),
  };
  const spans = decisionSpans(written, reader);
  // A decision whose decider held one of these is found on the next pass, as the evaluator finds it on re-entry.
  return spans.length === 0 ? written : withDecisionHeld(withDecisionsHeld(written, spans, reader, holding), context, holdings);
}

// A function written whole is made, not run, so a draw in its body is not taken where the choice is bound.
const answersAlikeWhenChosen = (arg: string): boolean => answersAsWritten(arg, isFunctionValueName) || parseLambda(arg.trim()) !== null;

/** What a name bound to a choice that may answer a union or a function stands for, when it is one `drawnChoiceParts`
 *  permits and every other argument is handed on as written (`answersAsWritten`) or is a LAMBDA: its decider held in the binding's turn, as a name bound just before
 *  it, and the choice bound with it held, so it is decided once and later bindings draw after it. Null otherwise. */
function drawnChoiceBinding(name: string, written: string, context: FunctionContext, holdings: Holdings): Binding | null {
  if (!mayHoldDecisions() || !((writesUnion(written) && answersUnion(written)) || choosesCallables(written, isFunctionValueName))) return null;
  const choice = drawnChoiceParts(written);
  if (choice === null || !choice.rest.every(answersAlikeWhenChosen)) return null;
  const held = hold(shapedValueOf(choice.decider, context), holdings, choice.decider);
  return bindingFor(name, `${choice.name}(${[held, ...choice.rest].join(",")})`, context, holdings);
}

/** The one reference a call bound answers (`INDEX(A1:A5,3)`, `IF(c,A3)`), so the name stands for it as
 *  for a reference written; null for anything else. */
function boundReference(written: string, context: FunctionContext): string | null {
  const reference = alikeReferenceOf(context)(written);
  return reference !== null && isSoleReference(reference) ? reference : null;
}

// A cell or a bounded range, on a sheet or not: a whole row or column is bound as its value, as before.
const BOUNDED_REFERENCE = /^(?:(?:'(?:[^']|'')+'|[^!:(),]+)!)?\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?$/i;

/** The binding of one whole drawing OFFSET (heldReferenceText.ts) resolved once now: the cell or bounded range it names,
 *  the error code it fails with, or the value of any other reference; null for any other text, an INDIRECT included,
 *  whose text may name a whole row the held resolution does not read. */
function drawnBinding(name: string, written: string, context: FunctionContext, holdings: Holdings): Binding | null {
  const reference = stripOuterParens(written).trim();
  if (!isWholeOffset(reference, EVALUATOR_QUOTES) || !isHeldReference(reference)) return null;
  const resolved = resolvedHeldReference(reference, context.evaluatorContext ?? context);
  if (isSpreadsheetError(resolved) || BOUNDED_REFERENCE.test(resolved)) return { name, text: resolved };
  return { name, text: hold(shapedValueOf(resolved, context), holdings, resolved) };
}

// LET(name1, value1, [name2, value2, …], calculation): each value may use the names before it.
const letHandler: FunctionHandler = (args, context) => {
  if (args.length < 3 || args.length % 2 === 0) return VALUE_ERROR;
  const pairs = Array.from({ length: (args.length - 1) / 2 }, (_, index) => ({ name: args[2 * index]?.trim() ?? "", written: args[2 * index + 1] ?? "" }));
  if (!pairs.every(isAcceptedLetBinding)) return NAME_ERROR;
  // Excel takes no LET without its calculation: one written empty is the call left too short.
  if (isWrittenEmpty(args.at(-1) ?? "")) throw tooFewArgumentsError(context.functionName, args.length);
  // A caller reading this LET again (SUMIF's sum range) would draw again what a LAMBDA call binds once; a LET binding
  // the name LET or a drawing function's would rebind the LET that call is written as.
  const bindsDraws = context.isCellFormula === true && !args.some((arg) => namesDrawOrLet(arg, EVALUATOR_QUOTES));
  return withHoldings((holdings) => {
    const bindings = pairs.reduce<Binding[]>((bound, { name, written }) => {
      const binding = bindingAfter(name, written, bound, context, holdings);
      bound.push("lambda" in binding ? { ...binding, bindsDraws } : binding);
      return bound;
    }, []);
    return shapedValueOf(substituteNames(args.at(-1) ?? "", bindings), context);
  });
};

// A LAMBDA that is not called has no value to show (Excel's #CALC!), even with a parameter written as a cell
// reference, as Excel's recordings show (`=LAMBDA(B1,x)`). Any other parameter that is not a valid name is #NAME?.
const isUncalledParameter = (written: string): boolean => isValidParameter(written) || matchesCellReference(written.trim());
const lambdaHandler: FunctionHandler = (args) => (args.slice(0, -1).every(isUncalledParameter) ? CALC_ERROR : NAME_ERROR);

/** An array argument whose elements a LAMBDA is given: each element's text, by row and column. */
interface ElementSource {
  rows: number;
  columns: number;
  textAt: (row: number, col: number) => string;
  /** One row's or one column's text: a range, or the held row or column. */
  rowText: (row: number) => string;
  columnText: (col: number) => string;
  /** The argument's value is the layout cap's refusal (layoutRefusal.ts), not one error element. */
  refused: boolean;
}

/** A range's elements are references to its cells, and its rows and columns ranges, as in `A1:A3*2`. */
function rangeSource(range: string): ElementSource | null {
  const bounds = parseRangeBounds(range.trim());
  if (!bounds) return null;
  const [top, left] = [Math.min(bounds.startRow, bounds.endRow), Math.min(bounds.startCol, bounds.endCol)];
  const [rows, columns] = [Math.abs(bounds.endRow - bounds.startRow) + 1, Math.abs(bounds.endCol - bounds.startCol) + 1];
  const cell = (row: number, col: number): string => `${indexToColumn(left + col)}${top + row}`;
  return {
    rows,
    columns,
    textAt: (row, col) => `${bounds.sheetPrefix}${cell(row, col)}`,
    rowText: (row) => `${bounds.sheetPrefix}${cell(row, 0)}:${cell(row, columns - 1)}`,
    columnText: (col) => `${bounds.sheetPrefix}${cell(0, col)}:${cell(rows - 1, col)}`,
    refused: false,
  };
}

function tableSource(table: CellArray, holdings: Holdings, elementsAsWritten: boolean, refused: boolean): ElementSource {
  return {
    rows: table.length,
    columns: table[0]?.length ?? 0,
    // An element is one value, as its value written in place would be.
    textAt: (row, col) => heldText(table[row]?.[col] ?? "", holdings, elementsAsWritten),
    rowText: (row) => hold([table[row] ?? []], holdings),
    columnText: (col) =>
      hold(
        table.map((cells) => [cells[col] ?? ""]),
        holdings,
      ),
    refused,
  };
}

const HELD_VALUE_IN_TEXT = /(?<![\w.$])LET\.VALUE\(/i;

/** Whether an argument's elements are each one value as written in place: neither a bare cell, read with its blank as 0,
 *  nor a held value not known to be one value, which may carry such a cell's element. */
const elementsReadAsWritten = (arg: string): boolean => !isSoleReference(arg) && !HELD_VALUE_IN_TEXT.test(withOneValueHoldsWritten(blankedLiterals(arg)));

/** The elements an array argument hands a LAMBDA: a range's cells, else its value's; an argument written
 *  empty is one blank element, as LET binds a name written empty. A value that is the cap's #NUM!, its read
 *  having met the cap, is that refusal. */
function elementSource(arg: string, context: FunctionContext, holdings: Holdings): ElementSource {
  const range = isSoleRangeReference(arg) ? rangeSource(arg) : null;
  if (range) return range;
  // The count is taken in the call's own argument, so reading the value keeps no more of this frame than before.
  return valueSource(layoutRefusalsHere(), shapedValueOf(emptyValueText(arg) ?? arg, context), arg, holdings);
}

/** An array argument's elements from its value, read once `refusalsBefore` refusals had been made. */
function valueSource(refusalsBefore: number, read: FormulaValue, arg: string, holdings: Holdings): ElementSource {
  const value = normalizedValue(read);
  const table = isCellArray(value) ? value : [[value]];
  const refused = layoutRefusalsHere() > refusalsBefore && soleErrorOf(table)?.code === LAYOUT_REFUSAL.code;
  return tableSource(table, holdings, elementsReadAsWritten(arg), refused);
}

/** A helper's answer, or the layout cap's refusal where one of its array arguments is that refusal. Its LAMBDA is
 *  still called as before, so the draws and reads it makes stay. */
const answerUnlessRefused = (sources: readonly ElementSource[], answer: FormulaValue): FormulaValue =>
  sources.some((source) => source.refused) ? LAYOUT_REFUSAL : answer;

/** A function argument, called with the texts of its arguments. */
type Callee = (argumentTexts: string[]) => FormulaValue;

/** A call's answer as a function argument's caller reads it by default: a one-cell table settles to its cell. */
const settledValueOf = (formula: string, context: FunctionContext): FormulaValue => normalizedValue(blankKeepingValueOf(formula, context));

const FUNCTION_NAME = new RegExp(`^${FUNCTION_NAME_SOURCE}$`, "i");

/** The registered function `text` names, bracketed or not (`SUM`, `(SUM)` as a LAMBDA's argument is written), or null. */
function functionName(text: string): string | null {
  const name = bareName(text);
  return name !== null && FUNCTION_NAME.test(name) && functionRegistry.hasFunction(name) ? name : null;
}

/** What a function argument is, given `parameterCount` values: a LAMBDA of that many parameters, or the name
 *  of a function that takes that many (Excel's eta-reduced LAMBDA, `SUM`). #NAME? for a LAMBDA with a
 *  parameter that is not a valid name, #VALUE! when it is neither. */
function functionArgument(arg: string, parameterCount: number, context: FunctionContext, read = settledValueOf): Callee | SpreadsheetError {
  // A LAMBDA handed in as a parameter's argument comes bracketed.
  const written = stripOuterParens(arg);
  if (hasInvalidParameter(written)) return NAME_ERROR;
  const lambda = parseLambda(written);
  if (lambda) return acceptsArgumentCount(lambda.params, parameterCount) ? (texts) => readInvocation(lambdaBody(lambda, texts), context, read) : VALUE_ERROR;
  const name = functionName(arg);
  const definition = name === null ? undefined : functionRegistry.get(name);
  if (name === null || !definition || !takesArgumentCount(definition, parameterCount)) return VALUE_ERROR;
  return (texts) => read(`${name}(${texts.join(",")})`, context);
}

/** What `read` answers for a LAMBDA's `body` at one invocation, its drawing fallbacks held for that invocation alone. */
const readInvocation = (body: string, context: FunctionContext, read: (formula: string, context: FunctionContext) => FormulaValue): FormulaValue =>
  readWithFallbacksHeld(body, context, (held) => read(held, context)) ?? read(body, context);

/** The LAMBDA's body over these argument texts; an optional parameter they leave out is omitted. */
function lambdaBody(lambda: Lambda, argumentTexts: string[]): string {
  const bindings = lambda.params.map(({ name }, index): Binding => ({ name, text: argumentTexts[index] ?? `(${OMITTED_ARGUMENT})` }));
  return substituteNames(lambda.body, bindings);
}

/** Where one value is wanted, a table of more than one cell is #CALC!. */
const singleCell = (value: FormulaValue): CellValue => (isCellArray(value) ? CALC_ERROR : value);

/** A function argument of `parameterCount` parameters, called with tables held for the call, its answer read by `read`. */
export function tableCallee(
  arg: string,
  parameterCount: number,
  context: FunctionContext,
  read = settledValueOf,
): ((tables: CellArray[]) => FormulaValue) | SpreadsheetError {
  const callee = functionArgument(arg, parameterCount, context, read);
  if (isSpreadsheetErrorValue(callee)) return callee;
  return (tables) => withHoldings((holdings) => callee(tables.map((table) => hold(table, holdings))));
}

/** What a function argument of one parameter answers for a table, or #VALUE! when it is none. A table answer is #CALC!. */
export function aggregatorFor(arg: string, context: FunctionContext): ((table: CellArray) => CellValue) | SpreadsheetError {
  const callee = tableCallee(arg, 1, context);
  return isSpreadsheetErrorValue(callee) ? callee : (table) => singleCell(callee([table]));
}

/** What a function argument of two parameters answers for two tables, or #VALUE! when it is none. A table answer is #CALC!. */
export function pairAggregatorFor(arg: string, context: FunctionContext): ((left: CellArray, right: CellArray) => CellValue) | SpreadsheetError {
  const callee = tableCallee(arg, 2, context);
  return isSpreadsheetErrorValue(callee) ? callee : (left, right) => singleCell(callee([left, right]));
}

/** The range arguments among `arrayArgs`, whose stored cells a refusal reads. */
const rangeArguments = (arrayArgs: readonly string[]): string[] => arrayArgs.filter((arg) => isSoleRangeReference(arg));

/** MAP's answer at one place of the combined shape: the LAMBDA over each source's element there, #N/A past a shorter one. */
const mapElement =
  (sources: readonly ElementSource[], callee: Callee) =>
  (row: number, col: number): CellValue => {
    const positions = sources.map((source) => ({ source, sourceRow: alignedIndex(source.rows, row), sourceCol: alignedIndex(source.columns, col) }));
    if (positions.some(({ sourceRow, sourceCol }) => sourceRow < 0 || sourceCol < 0)) return NA_ERROR;
    return singleCell(callee(positions.map(({ source, sourceRow, sourceCol }) => source.textAt(sourceRow, sourceCol))));
  };

// MAP(array1, [array2, …], lambda): the LAMBDA at each element, the arrays lined up as in A1:A3+B1:B3.
const mapHandler: FunctionHandler = (args, context) => {
  const callee = functionArgument(args.at(-1) ?? "", args.length - 1, context);
  if (isSpreadsheetErrorValue(callee)) return callee;
  return withHoldings((holdings) => {
    const arrayArgs = args.slice(0, -1);
    const sources = arrayArgs.map((arg) => elementSource(arg, context, holdings));
    const shape = combinedShape(sources.map((source) => ({ rows: source.rows, columns: source.columns })));
    const elementAt = mapElement(sources, callee);
    const refused = refusedOversizedTable(shape, rangeArguments(arrayArgs), () => elementAt(0, 0), context);
    if (refused !== null) return refused;
    return answerUnlessRefused(
      sources,
      Array.from({ length: shape.rows }, (_, row) => Array.from({ length: shape.columns }, (_cell, col) => elementAt(row, col))),
    );
  });
};

/** BYROW and BYCOL: the LAMBDA at each row (a column of answers) or each column (a row of answers). A source too
 *  large to lay out is refused as MAP's table is, after the LAMBDA at its first line, so no line is called per blank. */
const byLineHandler =
  (byRows: boolean): FunctionHandler =>
  (args, context) => {
    const callee = functionArgument(requiredArg(context, args, 1), 1, context);
    if (isSpreadsheetErrorValue(callee)) return callee;
    const arrayArg = requiredArg(context, args, 0);
    return withHoldings((holdings) => {
      const source = elementSource(arrayArg, context, holdings);
      const lineAt = (index: number): CellValue => singleCell(callee([byRows ? source.rowText(index) : source.columnText(index)]));
      const refused = refusedOversizedTable(source, rangeArguments([arrayArg]), () => lineAt(0), context);
      if (refused !== null) return refused;
      const lines = Array.from({ length: byRows ? source.rows : source.columns }, (_, index) => lineAt(index));
      return answerUnlessRefused([source], byRows ? lines.map((value) => [value]) : [lines]);
    });
  };

/** REDUCE's and SCAN's arguments read: the accumulating LAMBDA, the initial value and the array. */
interface Accumulation {
  callee: Callee;
  initial: FormulaValue;
  startingReference: string | null;
  source: ElementSource;
  holdings: Holdings;
}

/** The accumulator as the LAMBDA is given it at `step`: a reference initial value as written on the first, else the value held. */
const accumulatorText = ({ startingReference, holdings }: Accumulation, accumulator: FormulaValue, step: number): string =>
  step === 0 && startingReference !== null ? startingReference : hold(accumulator, holdings);

// REDUCE / SCAN([initial], array, lambda(accumulator, value)): an initial value left out is 0, as a
// blank argument reads in arithmetic.
const accumulatingHandler =
  (accumulate: (accumulation: Accumulation) => FormulaValue): FunctionHandler =>
  (args, context) => {
    const callee = functionArgument(requiredArg(context, args, 2), 2, context);
    if (isSpreadsheetErrorValue(callee)) return callee;
    const initial = args[0]?.trim() ? valueOf(args[0], context) : 0;
    const arrayArg = requiredArg(context, args, 1);
    return withHoldings((holdings) => {
      const source = elementSource(arrayArg, context, holdings);
      // Nothing is called before the refusal: on main the elements' list failed before the first call.
      const refused = refusedOversizedTable(source, rangeArguments([arrayArg]), () => undefined, context);
      return refused ?? answerUnlessRefused([source], accumulate({ callee, initial, startingReference: initialReference(args[0]), holdings, source }));
    });
  };

// REDUCE: the LAMBDA over every element in reading order.
const reduceHandler = accumulatingHandler((accumulation) =>
  elementTexts(accumulation.source).reduce<FormulaValue>(
    (accumulator, text, step) => accumulation.callee([accumulatorText(accumulation, accumulator, step), text]),
    accumulation.initial,
  ),
);

/** Every element's text in reading order. */
function elementTexts(source: ElementSource): string[] {
  return Array.from({ length: source.rows * source.columns }, (_, index) => source.textAt(Math.floor(index / source.columns), index % source.columns));
}

// SCAN: REDUCE's accumulator after each element, in the array's shape. An accumulator that is a table
// is #CALC! there, and carried on as that error.
const scanHandler = accumulatingHandler((accumulation) => {
  const { callee, initial, source } = accumulation;
  const steps: CellValue[] = [];
  elementTexts(source).reduce<FormulaValue>((accumulator, text, step) => {
    const next = singleCell(callee([accumulatorText(accumulation, accumulator, step), text]));
    steps.push(next);
    return next;
  }, initial);
  return Array.from({ length: source.rows }, (_, row) => steps.slice(row * source.columns, (row + 1) * source.columns));
});

/** A size MAKEARRAY is given: a whole number from 1 up, or null. */
const makeArraySize = (arg: string, context: FunctionContext): number | null => {
  const size = Math.trunc(numberArgument(arg, context));
  return size >= 1 ? size : null;
};

// MAKEARRAY(rows, columns, lambda(row, column)): the LAMBDA at each position, counted from 1. A size
// below 1, or a table larger than a sheet holds, is #VALUE!.
const makeArrayHandler: FunctionHandler = (args, context) => {
  const [rows, columns] = [makeArraySize(requiredArg(context, args, 0), context), makeArraySize(requiredArg(context, args, 1), context)];
  if (rows === null || columns === null || !fitsInSheet(rows, columns)) return VALUE_ERROR;
  const callee = functionArgument(requiredArg(context, args, 2), 2, context);
  if (isSpreadsheetErrorValue(callee)) return callee;
  return Array.from({ length: rows }, (_, row) => Array.from({ length: columns }, (_cell, col) => singleCell(callee([String(row + 1), String(col + 1)]))));
};

// ISOMITTED(value): whether a LAMBDA parameter was written empty in its call.
const isOmittedHandler: FunctionHandler = (args) => isOmittedText(args[0] ?? "");

// LAMBDA.CALLED(value): a call of a value that is no function, as Excel answers it: the value's error, else #VALUE!.
const calledValueHandler: FunctionHandler = (args, context) => {
  const value = valueOf(requiredArg(context, args, 0), context);
  return isSpreadsheetErrorValue(value) ? value : VALUE_ERROR;
};

// Deferred calls nested past the recursion limit are #NUM!, as Excel's recursion too deep is.
const deeperDeferredCall = recursionLimit();

// LAMBDA.APPLY(callee, arguments…): the call of a LAMBDA handed a LAMBDA, written out and inlined only now.
const deferredCallHandler: FunctionHandler = (args, context) =>
  deeperDeferredCall(() => valueOf(`(${requiredArg(context, args, 0)})(${args.slice(1).join(", ")})`, context));

// An omitted parameter used as a value reads as an empty argument does: 0. The information functions read it as blank.
const omittedValueHandler: FunctionHandler = () => 0;

const LET_LAMBDA_FUNCTIONS = [
  {
    name: "LET",
    handler: letHandler,
    minArgs: 3,
    maxArgs: 253,
    description: "Gives names to values and calculates with them: LET(name1, value1, [name2, value2, …], calculation); a value may use the names before it",
    examples: ["LET(total, SUM(A2:A9), total / COUNT(A2:A9))", "LET(x, A2:A9, y, x * 2, SUM(y))"],
  },
  {
    name: "LAMBDA",
    handler: lambdaHandler,
    minArgs: 1,
    maxArgs: 254,
    description:
      "A calculation over named parameters, LAMBDA(param1, [optional], …, calculation), called with arguments (LAMBDA(x, x*2)(3)) or given to MAP, BYROW, BYCOL or REDUCE",
    examples: ["LAMBDA(x, x * 2)(3)", "MAP(A2:A9, LAMBDA(x, x * 2))"],
  },
  {
    name: "MAP",
    asksSpillRoom: true,
    handler: mapHandler,
    minArgs: 2,
    maxArgs: 254,
    description: "Calls a LAMBDA with each element of one or more arrays, lined up as in A1:A3+B1:B3, and answers the results as a table",
    examples: ["MAP(A2:A9, LAMBDA(x, IF(x > 4, x * x, x)))", "MAP(A2:A9, B2:B9, LAMBDA(a, b, a * b))"],
  },
  {
    name: "BYROW",
    handler: byLineHandler(true),
    minArgs: 2,
    maxArgs: 2,
    description: "Calls a LAMBDA with each row of an array and answers one value per row, as a column (#CALC! for a row whose answer is a table)",
    examples: ["BYROW(A2:C9, LAMBDA(row, MAX(row)))"],
  },
  {
    name: "BYCOL",
    handler: byLineHandler(false),
    minArgs: 2,
    maxArgs: 2,
    description: "Calls a LAMBDA with each column of an array and answers one value per column, as a row (#CALC! for a column whose answer is a table)",
    examples: ["BYCOL(A2:C9, LAMBDA(col, SUM(col)))"],
  },
  {
    name: "SCAN",
    asksSpillRoom: true,
    handler: scanHandler,
    minArgs: 3,
    maxArgs: 3,
    description:
      "Calls a LAMBDA(accumulator, value) with each element of an array in reading order, as REDUCE does, and answers the accumulator after each one, in the array's shape",
    examples: ["SCAN(0, A2:A9, LAMBDA(total, x, total + x))", 'SCAN("", A2:C3, LAMBDA(a, b, a & b))'],
  },
  {
    name: "MAKEARRAY",
    handler: makeArrayHandler,
    minArgs: 3,
    maxArgs: 3,
    description: "Answers a table of the given rows and columns, each cell the LAMBDA(row, column) at its position counted from 1",
    examples: ["MAKEARRAY(3, 4, LAMBDA(row, col, row * col))", "MAKEARRAY(2, 2, LAMBDA(row, col, IF(row = col, 1, 0)))"],
  },
  {
    name: "ISOMITTED",
    handler: isOmittedHandler,
    minArgs: 1,
    maxArgs: 1,
    description:
      "TRUE when a LAMBDA parameter was left out of its call: its argument written empty (f(1,)), or an optional [parameter] not given; FALSE otherwise",
    examples: ["LAMBDA(a, b, IF(ISOMITTED(b), a, a + b))(1, )", "LAMBDA(a, [b], IF(ISOMITTED(b), a, a + b))(1)"],
  },
  {
    name: "REDUCE",
    handler: reduceHandler,
    minArgs: 3,
    maxArgs: 3,
    description:
      "Calls a LAMBDA(accumulator, value) with each element of an array in reading order, carrying its answer forward; an initial value left out is 0",
    examples: ["REDUCE(0, A2:A9, LAMBDA(total, x, total + x ^ 2))", "REDUCE(, A2:C3, LAMBDA(a, b, a + b))"],
  },
];

LET_LAMBDA_FUNCTIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Logical", spills: true }));
functionRegistry.register({
  name: HELD_VALUE,
  handler: heldValueHandler,
  minArgs: 1,
  maxArgs: 1,
  description: "The value a LET name or a LAMBDA parameter stands for while it is calculated; written by the engine, not by a formula",
  category: "Logical",
  spills: true,
  internal: true,
});
functionRegistry.register({
  name: CALLED_VALUE,
  handler: calledValueHandler,
  minArgs: 1,
  maxArgs: 1,
  description: "What a call of a value that is no function answers (its error, or #VALUE!); written by the engine, not by a formula",
  category: "Logical",
  internal: true,
});
functionRegistry.register({
  name: DEFERRED_CALL,
  handler: deferredCallHandler,
  minArgs: 1,
  maxArgs: 254,
  description: "A call of a LAMBDA handed a LAMBDA, inlined when it is evaluated; written by the engine, not by a formula",
  category: "Logical",
  spills: true,
  internal: true,
});
functionRegistry.register({
  name: OMITTED_ARGUMENT.replace("()", ""),
  handler: omittedValueHandler,
  minArgs: 0,
  maxArgs: 0,
  description: "What a LAMBDA parameter left out of its call stands for; written by the engine, not by a formula",
  category: "Logical",
  internal: true,
});
