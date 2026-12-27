/**
 * Formula Evaluator
 *
 * Evaluates spreadsheet formulas including functions, cell references, and arithmetic
 */
import { isCellPart, topLevelCalls, type WrittenCall } from "./topLevelCalls";
import {
  drawnArgumentKeys,
  isCellCall,
  writesRangeLet,
  firstDrawingPlace,
  keepsDrawingArguments,
  keepsDrawnArgument,
  keepsOperand,
  keptTableIn,
  readAheadTableIn,
  operandKeeper,
  readsAlikeAgain,
  type RangePlaceReads,
  withComputedRanges,
} from "./computedRangeReads";
import {
  type ReadAhead,
  emptyArgumentError,
  errorReadOnce,
  rangeReadingOf,
  readAheadFirst,
  refusesLogicalAhead,
  resolutionRangeRead,
  settlingTests,
} from "./argumentReadAhead";
import { bracketedOperand } from "./numberOperand";
import { answeredAtRoot, comparisonOperandValue, evalValidatedExpression, evaluateConcat } from "./validatedExpression";
import { argumentsAsReferences, blankAnswerFor, blankChosenBy, calledReferenceOf, referencedOperands } from "./answeredReferences";
import { blankComparisonSides, failureAt, formulaCaught, groupOutcome, isCellValue, loneReference, outcomeOf } from "./operandOutcomes";

import {
  CALL_NAMES,
  functionRegistry,
  errorElementsFor,
  handedArguments,
  isCallableName,
  isFunctionValueName,
  liftedOperands,
  answersChosenArgument,
  tooFewArgumentsError,
  type FunctionDefinition,
} from "./registry";
import { FUNCTION_NAME_SOURCE, nameStartBefore } from "./functionName";
import { BLANK_ELEMENT_CALL, blankElementRead, blankElementsAsZero, isBlankElement } from "./blankElement";

// "s": a line break kept in a text literal or quoted sheet name is part of the arguments.
const SIMPLE_CALL = new RegExp(`^(${FUNCTION_NAME_SOURCE})\\((.*)\\)$`, "is");
const CALL_START = new RegExp(`^(${FUNCTION_NAME_SOURCE})\\(`, "i");
const FOLLOWS_NAME = new RegExp(String.raw`[${NAME_CHARACTERS}$]$`, "u");
import type { CellValue, FormulaValue } from "./types";
import { withDefinedNames } from "./definedNameExpansion";
import { recursionLimit } from "./recursionLimit";
import { normalizedValue, rowsOfRange, scalarOf } from "./cellArray";
import { answerKeepingOneCell, keepsOneCellAnswer } from "./oneCellTables";
import { finiteAnswer } from "./finiteAnswer";
import { argumentArrayOperands, arrayOperands } from "./arrayExpression";
import { matchCallOverArray, type LiftedCall } from "./arrayMatchType";
import { indexCallOverArray } from "./arrayIndexArea";
import { countIfCallOverArray } from "./arrayCountIfRange";
import { insideElements } from "./elementCalls";
import { rekeyedCall } from "./rewrittenCallKeys";
import { carryReadAheadThroughRewrite, enterReadAheadArgument, keepsReadAhead, leaveReadAheadArgument, readAheadKey, takeReadAhead } from "./readAheadValues";
import { isSoleRangeReference } from "./spillCandidate";
import { numberFromText } from "./numericCoercion";
import { topLevelGroups } from "./concatPrecedence";
import { isEscapedAt } from "./escapes";
import { blankElementCallsAsZero, isBlankElementOperand, withBlankSides } from "./blankOperands";
import { caretToPow, rewriteComparisonEq, isSafeArithmetic, isSafeComparison } from "./translateFormula";
import { foldComparisons, splitTopLevelComparisons } from "./textComparison";
import { standsAloneInConcat } from "./concatOperand";
import { stripOuterParens } from "./outerParens";
import { closesBeforeEnd } from "./callExtent";
import { callInBrackets } from "./bracketedCall";
import { emptyArgumentsAsRead, refusedEmptyArgument } from "./emptyArgumentRefusal";
import { takesArgumentCount } from "./functionArity";
import { nameError, propagatedError, isFormulaError, undefinedNameError, type FormulaError } from "./formulaError";
import { answeredAheadOfMissingSheet, refuseMissingSheetBehind } from "./missingSheetPrecedence";
import { advancedScan, type ScanPoint } from "./callScan";
import { leftoverAnswer } from "./leftoverExpression";
import {
  CALC_ERROR,
  isSpreadsheetError,
  isSpreadsheetErrorValue,
  SPILL_ERROR,
  spreadsheetError,
  VALUE_ERROR,
  type SpreadsheetErrorCode,
} from "./spreadsheet-errors";
import { refusesRangeAnswer } from "./hugeTableAnswer";
import { firstWrittenErrorAt, loneWrittenError } from "./errorLiterals";
import { failureAsValue } from "./argumentFailure";
import { writtenValue } from "./aggregateCalculated";
import { READS_INDEX_ENDS, readsRangeAt, soleIndexEnd, standsBesideReadEnds, writesLogical } from "./indexRangeEnds";
import { cellErrorCode, isTypedCell } from "./cellError";
import { inlineLambdaCalls } from "./nameBinding";
import { calledValuesWritten, functionValueUsesWritten, isBareFunctionName } from "./functionValues";
import { spreadUnionArguments, type UnionAnswer } from "./unionArguments";
import { isUnion } from "./referenceAreas";
import { chosenAnswer } from "./unionCalls";
import { mayAnswerUnion } from "./unionReach";
import { answersAlikeReadAhead, indexCallReference, joinedAtRangeOperator, liftedIndexCall, ownFormula, resolveReferenceCalls } from "./referenceCalls";
import { isSoleReference } from "./spillCandidate";
import { settlingRangeError } from "./rangeSettlement";
import { drawsOrSamples, isDrawnTable } from "./drawnTable";
import { holdsTable, shapedValueOf, withHoldingScope, withReferenceHoldings } from "./functions/let-lambda";
import { heldOccurrences, withSpansWritten, writtenAs, type HeldSpan } from "./filterOccurrences";
import { resolvedHeldReference } from "./heldReferenceResolution";
import type { ReferenceResolver } from "./heldOccurrences";
import {
  computedRangeError,
  drawnTableReading,
  drawsOnlyInRangeTables,
  errorAtRangeArgument,
  type DeferredReading,
  type RangeReading,
  namesMissingSheet,
  readsFirstAt,
} from "./rangeArguments";
import { callsNothing, namesOnlyKnownSheets } from "./valueCallRangeEnd";
import { sheetNameMatching } from "./sheetNames";
import { isCellFormula, resolveChoiceRanges } from "./choiceRanges";
import { booleanOperandsAsNumbers, booleansAsNumbers, logicalLiteralsAsBooleans, loneBoolean } from "./logicalLiterals";
import { nonNumericTextAt, textOperandsAsNumbers } from "./textArithmetic";
import { endOfStringLiteral, findCellRefs, maskStringLiterals, parseFunctionArgs, renderOperand, substituteCellRefs } from "./expressionText";
import { evaluateCallOverArrays, evaluateOverArrays } from "./arrayEvaluation";
import { liftedSpreadingDraws, operandsSpreadingDraws, type SpreadScan } from "./drawnOperands";
import { blankedLiterals, percentAsDivision } from "./percentOperator";
import { withoutUnaryPlus } from "./unaryPlus";
import { isLoneLiteral, literalText } from "./stringLiterals";
import type { EvaluatorContext } from "./evaluatorContext";
import { evaluatedWithDecisionsHeld, withLetProbesHolding } from "./decisionsHeld";
import { withRangeChainsBoundedInEvaluatorForm, withSheetsWrittenInEvaluatorForm } from "./evaluatorFormReading";
import { NAME_CHARACTERS } from "./nameCharacters";
import { besideRangeOperator, decidedRange, rangeAwaitsCall, type DecidedRange } from "./rangeOperandValues";
import { withIsOmittedAnswered } from "./isOmittedAnswered";

const isDrawnTableText = (inner: string): boolean => isDrawnTable(inner, (called) => functionRegistry.isBuiltIn(called));
const answersUnion = (text: string): boolean => mayAnswerUnion(text, (called) => functionRegistry.isBuiltIn(called));

/** Whether the call `name` is the cell's whole formula `written`, read as written: no reader around it reads it again
 *  or as a range, no reference call was resolved (and drawn) ahead of it, and no unary `+` made a draw whole. */
function isWholeCellCall(name: string, written: string, resolved: string, context: EvaluatorContext): boolean {
  const text = written.trim();
  if (context.rootFormula?.trim() !== text || resolved.trim() !== text || withoutUnaryPlus(text) !== text) return false;
  const [, writtenName, argsStr] = text.match(SIMPLE_CALL) ?? [];
  return writtenName?.toUpperCase() === name && argsStr !== undefined && !closesBeforeEnd(argsStr);
}

/** The deferred reading of the call `name`, written as `written` and `resolved` once its reference calls were: only for
 *  the cell's own formula (a part of it may hold a rewrite of a draw), unchanged by that resolution, drawing in its range
 *  places' drawn tables alone. */
function deferredReadingOf(name: string, written: string, resolved: string, context: EvaluatorContext, reading: RangeReading): DeferredReading | undefined {
  if (context.rootFormula?.trim() !== written.trim() || resolved.trim() !== written.trim()) return undefined;
  const [, writtenName, argsStr] = written.trim().match(SIMPLE_CALL) ?? [];
  if (writtenName?.toUpperCase() !== name || argsStr === undefined || closesBeforeEnd(argsStr)) return undefined;
  const drawsOnlyInTables = drawsOnlyInRangeTables(name, parseFunctionArgs(argsStr), drawsOrSamples, isDrawnTableText);
  return drawsOnlyInTables ? drawnTableReading(reading, isDrawnTableText, (inner) => shapedValueOf(inner, { ...context, functionName: name })) : undefined;
}

// Calls taken element by element with an argument every element reads alike written once as calculated.
const OVER_ARRAY_CALLS: Readonly<Record<string, (call: LiftedCall) => string | null>> = {
  MATCH: matchCallOverArray,
  INDEX: indexCallOverArray,
  COUNTIF: countIfCallOverArray,
};

/** A call taken element by element with an argument every element reads alike written as calculated (arrayMatchType.ts,
 *  arrayIndexArea.ts, arrayCountIfRange.ts); null for a call written as it is taken. */
function overArrayCall(funcName: string, argsStr: string, formula: string, context: EvaluatorContext): string | null {
  const rewritten = OVER_ARRAY_CALLS[funcName.toUpperCase()];
  return rewritten === undefined ? null : rewritten(liftedCall(funcName, argsStr, formula, context));
}

/** An argument's value as a reading ahead already calculated it for this call (readAheadValues.ts), else calculated. */
function readAheadOr(funcName: string, args: string[], context: EvaluatorContext): (text: string) => FormulaValue {
  const calculated = failureAsValue(context.evaluateFormula);
  return (text) => {
    // The argument calculated is the last written so (INDEX's area, MATCH's match type), when two are written alike.
    const at = args.findLastIndex((arg) => arg.trim() === text.trim());
    const taken = takeReadAhead(context.currentCell, readAheadKey(funcName, args, at));
    return taken === undefined ? calculated(text) : taken.value;
  };
}

function liftedCall(funcName: string, argsStr: string, formula: string, context: EvaluatorContext): LiftedCall {
  const onKnownSheets = (text: string): boolean =>
    namesOnlyKnownSheets(text, (sheet) => context.sheetNames !== undefined && sheetNameMatching(context.sheetNames, sheet) !== null);
  return {
    name: funcName,
    args: parseFunctionArgs(argsStr),
    liftsAt: (place) => argumentArrayOperands(formula, CALL_NAMES, [place]).length > 0,
    // Only where a value is kept, so a calculation with none costs no more stack than it did.
    evaluate: keepsReadAhead(context.currentCell) ? readAheadOr(funcName, parseFunctionArgs(argsStr), context) : failureAsValue(context.evaluateFormula),
    writableAsValue: (text) => keepsOperand(text) && onKnownSheets(text),
    onKnownSheets,
    isPublicBuiltIn: (name) => functionRegistry.isBuiltIn(name) && functionRegistry.get(name)?.internal !== true,
    withinElements: insideElements(context.currentCell),
  };
}

/** The value of the call `fullMatch` written at `at` in `expr`, a blank element read as text where the call
 *  stands alone in a `&` and as a number anywhere else, as a blank cell is (blankElement.ts); a call that
 *  throws is rethrown as the error Excel answers there. */
function callValue(expr: string, fullMatch: string, at: number, context: EvaluatorContext): CellValue {
  try {
    const value = context.evaluateKeepingBlanks ? scalarOf(context.evaluateKeepingBlanks(fullMatch)) : context.evaluateFormula(fullMatch);
    return standsAloneInConcat(expr, at, at + fullMatch.length) ? blankElementRead(value, "text") : value;
  } catch (failure) {
    if (isFormulaError(failure)) throw failureAt(expr, at, failure, context);
    throw failure;
  }
}

/** The failure of a range starting at `rangeAt` of `expr` with a value for an operand: Excel's #VALUE!,
 *  unless an operand to the range's left fails first. */
const rangeValueFailure = (expr: string, rangeAt: number, context: EvaluatorContext): FormulaError =>
  failureAt(expr, rangeAt, propagatedError(VALUE_ERROR.code), context);

/** The reference a call standing as a range operand answers (`OFFSET(B2,0,0)`, `INDEX(A1:C3,2,2)`, `IF(1,B2)`), or
 *  null when it answers none: there the call is that reference, as in Excel, not its cell's value. */
function calledReference(call: string, context: EvaluatorContext): string | null {
  const chosen = chosenAnswer(call, (text) => formulaCaught(text, context), answersUnion);
  if (chosen !== null && chosen.trim() !== call.trim()) return isSoleReference(chosen) ? chosen.trim() : calledReference(chosen, context);
  const resolved = resolveReferenceCalls(call, context);
  if (resolved !== call && isSoleReference(resolved)) return resolved;
  return indexCallReference(call, context, "area");
}

/** `arg` with the one INDEX call ending its range (`soleIndexEnd`) written as the reference it picks, read where the
 *  argument is read, and the chain then bounded as the evaluator bounds it; a failed pick as its error code. */
export function rangeEndsWritten(arg: string, context: EvaluatorContext): string {
  const end = soleIndexEnd(arg, answersAlikeAgain);
  const pick = end === null ? null : indexCallReference(arg.slice(end.start, end.end), context, "area");
  if (end === null || pick === null) return arg;
  if (isSpreadsheetError(pick)) return pick;
  const written = joinedAtRangeOperator(arg.slice(0, end.start), pick, arg.slice(end.end), context.currentSheet);
  return withRangeChainsBoundedInEvaluatorForm(withSheetsWrittenInEvaluatorForm(written, context.currentSheet ?? null));
}

/** The arguments `argsStr` of a reader of range values (`name`) with each argument ending its range at one INDEX call
 *  (`soleIndexEnd`) written as the reference it picks, left to right, up to the first other argument that may answer
 *  anew when read again (a draw); null when none is, the call reads none of its arguments, one names a sheet the
 *  workbook lacks, or another argument calls what may answer a reference (`standsBesideReadEnds`). */
function withIndexEndsRead(name: string, func: FunctionDefinition, argsStr: string, context: EvaluatorContext): string | null {
  if (!READS_INDEX_ENDS.has(name)) return null;
  const args = parseFunctionArgs(argsStr);
  if (!readsArguments(name, func, args) || args.some((arg) => namesMissingSheet(arg, context.sheetNames) || writesLogical(arg))) return null;
  const endsAt = args.map((arg, at) => readsRangeAt(name, at) && soleIndexEnd(arg, answersAlikeAgain) !== null);
  const barrier = args.findIndex((arg, at) => !endsAt[at] && !answersAlikeAgain(arg));
  const readsAt = (at: number): boolean => (barrier === -1 || at < barrier) && endsAt[at] === true;
  if (args.some((arg, at) => !readsAt(at) && !standsBesideReadEnds(arg))) return null;
  const read = args.map((arg, at) => (readsAt(at) ? indexEndsRead(arg, context) : arg));
  return read.some((arg, at) => arg !== args[at]) ? read.join(",") : null;
}

/** `arg` with its INDEX range end written as the reference it picks, a failure as its error code. */
function indexEndsRead(arg: string, context: EvaluatorContext): string {
  const read = failureAsValue((text: string) => rangeEndsWritten(text, context))(arg);
  return typeof read === "string" ? read : read.code;
}

/** The call `funcName(argsStr)`, written `formula`, as read on: its INDEX range ends read (`withIndexEndsRead`), the
 *  values kept for it rekeyed. */
function callReadOn(
  funcName: string,
  func: FunctionDefinition,
  argsStr: string,
  formula: string,
  context: EvaluatorContext,
): { formula: string; argsStr: string } {
  // Only the cell's whole formula: a piece of it may be evaluated once per element of an enclosing lift.
  const read = isCellFormula(formula, context) ? withIndexEndsRead(funcName.toUpperCase(), func, argsStr, context) : null;
  if (read === null) return { formula, argsStr };
  const rewritten = `${funcName}(${read})`;
  carryReadAheadThroughRewrite(context.currentCell, formula, rewritten, rekeyedCall(funcName, argsStr, rewritten));
  return { formula: rewritten, argsStr: read };
}

const answersAlikeAgain = (text: string): boolean => answersAlikeReadAhead(text, blankedLiterals(text));

/** The failure of a range `decided` by an operand that is a value or an error: that operand's error when it evaluates
 *  to one (`A1:(1/0)`), else #VALUE!. */
function rangeFailure(expr: string, decided: DecidedRange, context: EvaluatorContext): FormulaError {
  if (decided.kind === "literal") return rangeValueFailure(expr, decided.rangeStart, context);
  const outcome = outcomeOf(expr.slice(decided.operandStart, decided.operandEnd), context);
  const code = isSpreadsheetErrorValue(outcome) ? outcome.code : VALUE_ERROR.code;
  return failureAt(expr, decided.rangeStart, propagatedError(code), context);
}

/** `expr` with each top-level bracketed part evaluated and written as its
 *  value. A part that is only a reference is left for the substitution, which knows a blank
 *  cell from a 0 (#127), and a range is left as written. */
function withGroupsEvaluated(expr: string, context: EvaluatorContext): string {
  const groups = topLevelGroups(expr).filter(({ open, close }) => {
    // A bracket right after a name is not a group: the calls are already replaced by their
    // values, so what is left (`A1(2)`) is malformed and stays so.
    const inner = expr.slice(open + 1, close).trim();
    const followsName = FOLLOWS_NAME.test(expr.slice(0, open));
    // A `:` makes a range; one inside a literal (`("x"<>"C:")`) does not.
    return !followsName && inner !== "" && !maskStringLiterals(inner).includes(":") && loneReference(inner) === null && !isBlankElementOperand(inner);
  });
  const outcomes = groups.map(({ open, close }) => groupOutcome(expr, open, close, context));
  const failed = outcomes.findIndex(isFormulaError);
  const failure = outcomes[failed];
  if (isFormulaError(failure)) throw failureAt(expr, groups[failed]?.open ?? 0, failure, context);
  return groups.reduceRight((rewritten, { open, close }, index) => {
    const value = outcomes[index];
    return rewritten.slice(0, open) + renderOperand(isFormulaError(value) ? null : value) + rewritten.slice(close + 1);
  }, expr);
}

/**
 * Evaluate a formula string
 *
 * Supports:
 * - Function calls: SUM(A1:A10), ROUND(B2, 2)
 * - Cell references: A1, B2, Sheet1!A1
 * - Arithmetic: 2+3, A1*B1, (A1+B1)/2
 * - Nested expressions: ROUND(SUM(A1:A10)/COUNT(A1:A10), 2)
 *
 * A genuine failure THROWS (a typed FormulaError or any handler error) rather
 * than returning the raw formula text; the calculator classifies it into
 * errors[] and shows the Excel error value in the cell (#2359).
 *
 * @param formula - Formula string (without leading =)
 * @param context - Evaluation context with cell/range accessors
 * @returns Evaluated result (number or string)
 */
const lambdaCallsInlined = (text: string): string => (/lambda/i.test(text) ? inlineLambdaCalls(text) : text);

/** `text` with its LAMBDA calls inlined and its function values written as the rules in functionValues.ts read them. */
function withFunctionValuesWritten(text: string): string {
  const inlined = lambdaCallsInlined(text);
  const called = calledValuesWritten(inlined, isFunctionValueName);
  return functionValueUsesWritten(called === inlined ? called : lambdaCallsInlined(called), isFunctionValueName);
}

export const evaluateFormula = (writtenFormula: string, context: EvaluatorContext): FormulaValue =>
  blankElementsAsZero(evaluateKeepingBlanks(writtenFormula, context));

// Named LAMBDA calls written out one level per evaluation: past the recursion limit, #NUM!.
const oneLevelDeeper = recursionLimit();

/** A formula's value as `evaluateFormula` answers it, an array's blank elements kept (blankElement.ts):
 *  only for the readers that tell one from a 0. */
export function evaluateKeepingBlanks(writtenFormula: string, context: EvaluatorContext): FormulaValue {
  // A defined name still standing is a named LAMBDA's call of itself: written out now, one recursion level deeper. A call
  // in brackets is evaluated again without them, where it is written out, so that one call counts one level.
  const expands = context.definedNames !== undefined && callInBrackets(writtenFormula.trim()) === null;
  const named = expands && context.definedNames !== undefined ? withDefinedNames(writtenFormula, context.definedNames) : writtenFormula;
  return named === writtenFormula ? evaluateNamed(named, context) : oneLevelDeeper(() => evaluateNamed(named, context));
}

/** `evaluateKeepingBlanks` past the defined names, which are written in. */
/** How `liftedSpreadingDraws` scans the call `name` (`func`) written with `argsStr`, its arguments parsed once, when asked. */
function spreadScan(name: string, func: FunctionDefinition, argsStr: string): SpreadScan {
  const parsed: { args?: string[] } = {};
  const args = (): string[] => (parsed.args ??= parseFunctionArgs(argsStr));
  return {
    names: CALL_NAMES,
    isBuiltIn: (called) => functionRegistry.isBuiltIn(called),
    keepsWhole: (text) => readsArguments(name, func, args()) && keepsDrawnArgument(name, args(), text),
    readsAgain: (text) => readsAlikeAgain(name, args(), text),
  };
}

/** Whether the call `name` (`func`) reads `writtenArgs` at all: one refusing an empty place, or given too few or too
 *  many arguments once its empty places are read, is refused before any is read. */
const readsArguments = (name: string, func: FunctionDefinition, writtenArgs: readonly string[]): boolean =>
  refusedEmptyArgument(name, writtenArgs, func.minArgs ?? 0) === undefined &&
  takesArgumentCount(func, handedArguments(emptyArgumentsAsRead(name, writtenArgs), func).length);

/** How `withOccurrencesHeld` holds a value it calculated, and a reference unread. */
interface Holders {
  hold: (value: FormulaValue, written?: string) => string;
  reserve: (resolve: ReferenceResolver) => string;
}

/** `formula` with each reference at `spans` held unread, to be resolved as the reference call it is when first read,
 *  and each selector there calculated now, in the order written, and written as its value. */
function withOccurrencesHeld(formula: string, spans: readonly HeldSpan[], holders: Holders, context: EvaluatorContext): string {
  const evaluateShaped = failureAsValue(context.evaluateTableKeepingBlanks ?? context.evaluateTable ?? context.evaluateFormula);
  const heldText = (text: string, kind: HeldSpan["kind"]): string => {
    if (kind === "reference") return holders.reserve(() => resolvedHeldReference(text, context));
    const value = evaluateShaped(text);
    return writtenValue(value) ?? holders.hold(value, text);
  };
  const kinds = spans.map(({ kind }) => kind);
  return withSpansWritten(formula, spans, (text) => heldText(text, kinds.shift() ?? "reference"));
}

function evaluateNamed(writtenFormula: string, context: EvaluatorContext): FormulaValue {
  // A LAMBDA called where it is written (`LAMBDA(x, x*2)(3)`) is its body over the arguments.
  const sheetOnce = withSheetsWrittenInEvaluatorForm(writtenFormula, context.currentSheet ?? null);
  // An ISOMITTED argument that can be no omitted parameter is made inert before anything reads ahead in it.
  const inlined = withIsOmittedAnswered(withFunctionValuesWritten(sheetOnce));
  // A function's name written alone is the function as a value, which a cell cannot show (Excel's #CALC!).
  if (isBareFunctionName(inlined, isFunctionValueName)) return CALC_ERROR;
  // A drawing reference FILTER or XLOOKUP reads only when it finds nothing is held unread, and resolved once if read;
  // a lookup value or mode that draws is decided first, as LET binds it.
  const occurrences = isCellFormula(inlined, context) && writtenAs(ownFormula(context), inlined) ? heldOccurrences(inlined) : [];
  if (occurrences.length > 0)
    return withHoldingScope((hold) =>
      withReferenceHoldings((reserve) => evaluateNamed(withOccurrencesHeld(inlined, occurrences, { hold, reserve }, context), context)),
    );
  // A choice decided by a draw is decided once, ahead of the rest, as an outer LET binds it (heldDecisions.ts).
  const held = evaluatedWithDecisionsHeld(inlined, context, standingFor(isCellPart(writtenFormula, context), context));
  if (held !== null) return held;
  // OFFSET and INDIRECT name a reference: each call is replaced by it before anything reads the formula.
  // A TRIMRANGE call that is the whole formula keeps the range its resolution read, for the call's own reading.
  const ranges = new Map<string, FormulaValue>();
  const resolved = withRangeChainsBoundedInEvaluatorForm(
    resolveReferenceCalls(resolveChoiceRanges(inlined, context), context, calledReferenceOf(context), resolutionRangeRead(context, ranges)),
  );
  const probe: UnionAnswer = (call) => chosenAnswer(call, (text) => formulaCaught(text, context), answersUnion);
  const written: WrittenForms = { inlined, resolved, ranges, isCellPart: () => isCellPart(writtenFormula, context) };
  return withLetProbesHolding(resolved, context, probe, (answer) => evaluateReferenced(spreadUnionArguments(resolved, answer), written, context));
}

/** The formula as `evaluateNamed` reads it on the way to `referenced`, for the readings that look back at it. */
interface WrittenForms {
  inlined: string;
  resolved: string;
  ranges: Map<string, FormulaValue>;
  /** Whether the formula is the cell's own (`isCellPart`). */
  isCellPart: () => boolean;
}

/** Whether `text` is one call written whole, nothing outside its brackets, that writes a LET it may keep
 *  (`writesRangeLet`): only such a call is read again unpadded, any other keeping its padded reading. */
function isSoleRangeLetCall(text: string): boolean {
  const [, name, argsStr] = text.match(SIMPLE_CALL) ?? [];
  return name !== undefined && argsStr !== undefined && !closesBeforeEnd(argsStr) && writesRangeLet(name.toUpperCase(), parseFunctionArgs(argsStr));
}

/** Evaluates a text rewritten whole from a formula, standing for it: for the cell's formula (or a part `isCellPart`
 *  accepts) as `cellRewrite`. */
const standingFor =
  (isPart: boolean, context: EvaluatorContext) =>
  (rewritten: string): FormulaValue =>
    evaluateKeepingBlanks(rewritten, isPart ? { ...context, cellRewrite: rewritten } : context);

/** `evaluateNamed` past the union reading: `referenced` is the resolved formula with its unions read. */
function evaluateReferenced(referenced: string, { inlined, resolved, ranges, isCellPart }: WrittenForms, context: EvaluatorContext): FormulaValue {
  // TRUE written in the formula reads as a logical cell does from here on, `10%` as 0.1, and a unary `+` is dropped.
  const formula = percentAsDivision(logicalLiteralsAsBooleans(withoutUnaryPlus(referenced)));
  // Read as the calls are, after the rewrites above.
  const cellCalls = (): readonly WrittenCall[] => (isCellPart() ? topLevelCalls(formula) : []);
  // A formula that is one string literal is its text. Only one: `"a"="b"` also
  // starts and ends with a quote, and is a comparison.
  const trimmed = formula.trim();
  // A union of references (`(A1,B1)`) has no value of its own: only a function that reads its areas can use it.
  if (isUnion(trimmed)) return VALUE_ERROR;
  if (isLoneLiteral(trimmed)) return literalText(trimmed);

  const loneError = loneWrittenError(trimmed);
  if (loneError !== undefined) return spreadsheetError(loneError);
  // A range decided by a value or an error is that answer, whichever reader the formula would go on to.
  const decidedAtStart = decidedRange(formula);
  if (decidedAtStart !== undefined) throw rangeFailure(formula, decidedAtStart, context);

  // A formula that is a range and nothing else, perhaps in brackets, answers its cells, each as `=A1` reads it.
  const range = stripOuterParens(trimmed);
  if (isSoleRangeReference(range)) {
    if (refusesRangeAnswer(range, context)) return SPILL_ERROR;
    const cells = (context.getRangeValuesRaw ? rowsOfRange(range, context.getRangeValuesRaw) : null) ?? context.getRangeGrid?.(range);
    if (cells) return normalizedValue(cells);
  }
  const bracketedCall = callInBrackets(trimmed);
  if (bracketedCall !== null) return evaluateKeepingBlanks(bracketedCall, context);

  // Check if it's a SIMPLE function call (not a complex expression)
  // We need to ensure the formula is JUST a function, not "FUNC(...) + something"
  // A sole call padded with spaces writing a LET it may keep is that call, read as the cell's own where the formula is.
  if (trimmed !== formula && isSoleRangeLetCall(trimmed)) return standingFor(isCellPart(), context)(trimmed);
  const [, funcName, argsText] = formula.match(SIMPLE_CALL) ?? [];
  if (funcName !== undefined && argsText !== undefined && isCallableName(funcName)) {
    const isValidFunction = !closesBeforeEnd(argsText);

    // Normalize function name to uppercase for registry lookup
    const normalizedFuncName = funcName.toUpperCase();
    const func = functionRegistry.get(normalizedFuncName);

    if (func && isValidFunction) {
      // An argument ending its range at an INDEX call is read as the reference it picks, in turn, before anything reads it.
      const { formula: call, argsStr } = callReadOn(funcName, func, argsText, formula, context);
      // Given an array where it takes one value, it answers element by element (`ABS(A1:A3)`).
      const lifted = liftedSpreadingDraws(normalizedFuncName, call, liftedOperands(normalizedFuncName, call), spreadScan(normalizedFuncName, func, argsStr));
      const withReferences = referencedOperands(call, lifted, context);
      if (withReferences !== call) {
        carryReadAheadThroughRewrite(context.currentCell, call, withReferences, rekeyedCall(funcName, argsStr, withReferences));
        return standingFor(isCellPart(), context)(withReferences);
      }
      const rewrittenOverArray = lifted.length > 0 ? overArrayCall(funcName, argsStr, call, context) : null;
      const standsForCall = isCellPart() && rewrittenOverArray !== null && keepsDrawingArguments(argsStr, rewrittenOverArray);
      if (rewrittenOverArray !== null) return standingFor(standsForCall, context)(rewrittenOverArray);
      const liftedValue =
        lifted.length > 0
          ? evaluateCallOverArrays(
              call,
              lifted,
              context,
              errorElementsFor(normalizedFuncName),
              blankAnswerFor(normalizedFuncName, context),
              operandKeeper(normalizedFuncName, parseFunctionArgs(argsStr), ranges),
            )
          : null;
      if (liftedValue !== null) return liftedValue;

      const writtenArgs = parseFunctionArgs(argsStr);
      const refusedEmpty = refusedEmptyArgument(normalizedFuncName, writtenArgs, func.minArgs ?? 0);
      const failsWhole = (arg: string): boolean => namesMissingSheet(arg, context.sheetNames);
      // The early error checks read an operand the lift probe drew from its kept value, not from a new draw.
      const liftKept = withComputedRanges(context, ranges);
      if (refusedEmpty !== undefined) {
        const refusal = emptyArgumentError(writtenArgs.slice(0, refusedEmpty), liftKept);
        refuseMissingSheetBehind(normalizedFuncName, writtenArgs, spreadsheetError(refusal.display), failsWhole);
        throw refusal;
      }
      const handedArgs = handedArguments(emptyArgumentsAsRead(normalizedFuncName, writtenArgs), func);
      // Taken before a drawing range is settled into `args` as a value, which would hide its draw.
      const firstDrawing = firstDrawingPlace(handedArgs);
      const args = argumentsAsReferences(normalizedFuncName, handedArgs, context);

      // Validate argument count
      if (func.minArgs !== undefined && args.length < func.minArgs) {
        throw tooFewArgumentsError(normalizedFuncName, func.minArgs);
      }
      if (func.maxArgs !== undefined && args.length > func.maxArgs) {
        throw new Error(`${normalizedFuncName} accepts at most ${func.maxArgs} argument${func.maxArgs !== 1 ? "s" : ""}`);
      }
      const rangePlaceReads: RangePlaceReads = new Map();
      const reading = rangeReadingOf(context, ranges, rangePlaceReads);
      const earlierError = errorReadOnce(liftKept, ranges);
      // A drawing range argument settled where it is read is written into `args` as what it read as.
      const rangeError = errorAtRangeArgument(
        normalizedFuncName,
        args,
        earlierError,
        settlingRangeError(
          normalizedFuncName,
          args,
          {
            evaluator: context,
            tests: settlingTests(reading),
            written: isWholeCellCall(normalizedFuncName, inlined, resolved, context) ? handedArgs : undefined,
          },
          earlierError,
          (arg, place) =>
            computedRangeError(arg, reading, () =>
              readsFirstAt(normalizedFuncName, args, place, (earlier) => reading.decidedAhead(earlier) && callsNothing(earlier), earlierError),
            ),
        ),
        deferredReadingOf(normalizedFuncName, inlined, resolved, context, reading),
      );
      if (rangeError !== undefined) {
        refuseMissingSheetBehind(normalizedFuncName, args, spreadsheetError(rangeError), failsWhole);
        throw propagatedError(rangeError);
      }
      const drawnKeys = drawnArgumentKeys(normalizedFuncName, args, () => isCellCall(normalizedFuncName, writtenArgs, cellCalls), firstDrawing);
      const readers = withComputedRanges(context, ranges, drawnKeys);
      const readAhead: ReadAhead = new Map();
      if (refusesLogicalAhead(normalizedFuncName, args, readers, readAhead, drawnKeys)) {
        refuseMissingSheetBehind(normalizedFuncName, args, VALUE_ERROR, failsWhole);
        return VALUE_ERROR;
      }

      // Execute function with context. Only a function that says it may answer a table answers one.
      const result = answeredAheadOfMissingSheet(normalizedFuncName, args, failsWhole, () =>
        finiteAnswer(
          func.handler(args, {
            functionName: normalizedFuncName,
            getCellValue: context.getCellValue,
            getRangeValues: readers.getRangeValues,
            getRangeValuesRaw: readers.getRangeValuesRaw,
            getRangeValuesKeepingBlanks: readers.getRangeValuesKeepingBlanks,
            getFilledRangeValues: readers.getFilledRangeValues,
            getCriteriaRangeCells: readers.getCriteriaRangeCells,
            getSparseRangeValues: context.getSparseRangeValues,
            getRowLocalExpression: context.getRowLocalExpression,
            countFilledCells: context.countFilledCells,
            evaluateFormula: readAheadFirst(readAhead, failureAsValue(readers.evaluateFormula, failsWhole)),
            evaluateValue: readers.evaluateValue && failureAsValue(readers.evaluateValue, failsWhole),
            evaluateKeepingBlanks: readers.evaluateKeepingBlanks && failureAsValue(readers.evaluateKeepingBlanks, failsWhole),
            getCalledTableKeepingBlanks: readers.getCalledTableKeepingBlanks,
            keptTableOf: keptTableIn(ranges, args),
            readAheadTableOf: readAheadTableIn(rangePlaceReads, args),
            getRangeNumbersKeepingBlanks: readers.getRangeNumbersKeepingBlanks,
            evaluateTable: context.evaluateTable && failureAsValue(context.evaluateTable, failsWhole),
            evaluateTableKeepingBlanks: context.evaluateTableKeepingBlanks && failureAsValue(context.evaluateTableKeepingBlanks, failsWhole),
            evaluateOrFail: readAheadFirst(readAhead, readers.evaluateFormula),
            getRangeGrid: readers.getRangeGrid,
            getRangeGridCells: context.getRangeGridCells,
            valueOnlyRange: context.valueOnlyRange,
            isCellEmpty: context.isCellEmpty,
            isBlankReference: (arg) => {
              const ref = loneReference(arg);
              return ref !== null && context.isCellEmpty?.(ref) === true;
            },
            preferDDMMYYYY: context.preferDDMMYYYY,
            monthFirstDates: context.monthFirstDates,
            currentCell: context.currentCell,
            currentSheet: context.currentSheet,
            cellFormula: context.cellFormula,
            answeringFormula: context.answeringFormula,
            cellFormat: context.cellFormat,
            shownFormatAt: context.shownFormatAt,
            sheetNames: context.sheetNames,
            spillAreaOf: context.spillAreaOf,
            rowHiding: context.rowHiding,
            pivotTableAt: context.pivotTableAt,
            drawSparkline: context.drawSparkline,
            attachFormat: context.attachFormat,
            refusesTable: func.asksSpillRoom === true ? context.refusesTable : undefined,
          }),
        ),
      );
      if (func.spills !== true && !answersChosenArgument(normalizedFuncName)) return scalarOf(result);
      return answerKeepingOneCell(result, context.keepsOneCellTable === true && keepsOneCellAnswer(normalizedFuncName, args, holdsTable));
    }

    // A balanced `NAME(...)` spanning the whole formula whose NAME is not a
    // registered function is an unrecognized name — Excel's #NAME?. Surfacing
    // it here also stops the arithmetic path below from recursing on it forever
    // and leaving the literal text in the cell (#2359).
    if (isValidFunction && !func) {
      throw nameError(normalizedFuncName);
    }
  }

  // An expression over arrays (`A1:A3*2`, `{1,2}&"x"`) answers a table, element by element.
  // A range waiting on a call's answer is no array: the calls are evaluated in turn below and the range then decided.
  const operands = rangeAwaitsCall(formula) ? [] : arrayOperands(formula, CALL_NAMES);
  if (operands.length > 0) {
    const withReferences = referencedOperands(formula, operands, context);
    if (withReferences !== formula) return evaluateKeepingBlanks(withReferences, context);
    return evaluateOverArrays(
      formula,
      operandsSpreadingDraws(formula, CALL_NAMES, (name) => functionRegistry.isBuiltIn(name)),
      context,
    );
  }

  // Handle simple arithmetic expressions with cell references
  // First, replace any function calls within the expression
  let expr = formula;

  // Find and evaluate function calls (e.g., TODAY(), SUM(A1:A10), LOWER(A1), etc.)
  // Use a simpler approach: find function names followed by parentheses
  // and manually parse the matching closing parenthesis
  let searchIndex = 0;
  let scanPoint: ScanPoint | undefined;

  while (searchIndex < expr.length) {
    scanPoint = advancedScan(scanPoint, { text: expr, at: searchIndex });
    // A call written inside a string literal is text, not a call.
    if (expr[searchIndex] === '"' || expr[searchIndex] === "'") {
      searchIndex = endOfStringLiteral(expr, searchIndex);
      continue;
    }
    const [, calledName] = expr.substring(searchIndex).match(CALL_START) ?? [];
    const nameStart = calledName === undefined ? searchIndex : nameStartBefore(expr, searchIndex);
    if (nameStart < searchIndex) throw undefinedNameError(expr.slice(nameStart, searchIndex + (calledName ?? "").length));
    if (calledName === undefined || !isCallableName(calledName)) {
      // No more functions found, move to next character
      searchIndex++;
      if (searchIndex >= expr.length) break;
      continue;
    }

    const funcStartIndex = searchIndex;
    const argsStartIndex = searchIndex + calledName.length + 1;

    // Find matching closing parenthesis
    let depth = 1;
    let argsEndIndex = argsStartIndex;
    let inString = false;
    let stringChar = "";

    while (argsEndIndex < expr.length && depth > 0) {
      const char = expr[argsEndIndex];
      // Track string boundaries
      if ((char === '"' || char === "'") && !isEscapedAt(expr, argsEndIndex)) {
        if (!inString) {
          inString = true;
          stringChar = char;
        } else if (char === stringChar) {
          inString = false;
          stringChar = "";
        }
      }

      // Only count parens outside of strings
      if (!inString) {
        if (char === "(") depth++;
        else if (char === ")") depth--;
      }
      argsEndIndex++;
    }

    if (depth === 0) {
      const fullMatch = expr.substring(funcStartIndex, argsEndIndex);
      // A value before a range operator fails the range before the call after it is evaluated, or even looked into.
      const decidedBefore = decidedRange(expr, funcStartIndex);
      if (decidedBefore !== undefined) throw rangeFailure(expr, decidedBefore, context);
      // A call answering an empty cell is written as its reference, read below as the cell is.
      const blankCell = blankChosenBy(fullMatch, context);
      if (blankCell !== null) {
        expr = expr.substring(0, funcStartIndex) + blankCell + expr.substring(argsEndIndex);
        searchIndex = funcStartIndex + blankCell.length;
        continue;
      }
      const beside = besideRangeOperator(expr, funcStartIndex, argsEndIndex);
      // An INDEX taken element by element is read for its reference and calculated in one scope, so its area is drawn
      // once; read inline, as OFFSET's base is, so a chain of cells costs no more stack than it did.
      const lifted = beside ? liftedIndexCall(fullMatch) : null;
      const read: { reference?: string | null; value?: { result: CellValue } } = {};
      if (lifted !== null) enterReadAheadArgument(context.currentCell, lifted);
      try {
        read.reference = beside ? calledReference(fullMatch, context) : null;
        if (lifted !== null && read.reference === null) read.value = { result: callValue(expr, fullMatch, funcStartIndex, context) };
      } finally {
        if (lifted !== null) leaveReadAheadArgument();
      }
      const { reference: operandReference = null } = read;
      // With the call written as its reference, the formula is read afresh: it may now be a range, or an array over one.
      if (operandReference !== null)
        return evaluateKeepingBlanks(
          joinedAtRangeOperator(expr.substring(0, funcStartIndex), operandReference, expr.substring(argsEndIndex), context.currentSheet),
          context,
        );
      const result = read.value === undefined ? callValue(expr, fullMatch, funcStartIndex, context) : read.value.result;
      // A nested call that errored poisons the expression the same way an
      // errored reference does — substituting it produced `"#NUM!"+1` text.
      // Only the error VALUE counts: text that merely spells an error (CONCAT)
      // is an ordinary operand.
      if (isSpreadsheetErrorValue(result)) throw failureAt(expr, funcStartIndex, propagatedError(result.code), context);
      // A string result is rendered like a cell's text, escapes included — wrapped
      // in bare quotes, a result holding `"` or ending in `\` broke the expression.
      // Numbers and booleans are wrapped in parentheses.
      // A blank element stays written as its call until the comparison sides are read (blankOperands.ts).
      const replacement = isBlankElement(result) ? BLANK_ELEMENT_CALL : typeof result === "string" ? renderOperand(result) : bracketedOperand(result);
      expr = expr.substring(0, funcStartIndex) + replacement + expr.substring(argsEndIndex);
      // Continue from after the replacement
      searchIndex = funcStartIndex + replacement.length;
    } else {
      searchIndex++;
    }
  }

  const decided = decidedRange(expr);
  if (decided !== undefined) throw rangeFailure(expr, decided, context);

  // An error written among the operands is the answer, as an errored call's is.
  const writtenError = firstWrittenErrorAt(expr);
  if (writtenError !== undefined) throw failureAt(expr, writtenError.at, propagatedError(writtenError.code), context);

  // A bracketed part is a value of its own, as a call is: `("a"="b")&"x"` joins the comparison's
  // answer, where the whole formula used to come back as its text.
  expr = withGroupsEvaluated(expr, context);

  // Then replace cell references with their values. Detection skips quoted
  // string literals so a `"A1"` constant is not read as a reference.
  const cellRefs = findCellRefs(expr);

  // A formula that is nothing but one reference returns that cell's value
  // directly. Rendering it into an expression first would mean escaping the
  // text, and the escapes would survive into the result — `=A1` on a cell
  // holding `say "hi"` would come back `say \"hi\"`. Surrounding whitespace
  // (`= A1`, `=A1 `) is part of "nothing but one reference", so compare the
  // span against the trimmed expression rather than the raw one.
  // Brackets that wrap all of it change nothing: `=(A1)` is A1's value too.
  const soleRef = loneReference(expr);
  if (soleRef !== null) return context.getCellValue(soleRef);

  const expressionWithRefs = expr;
  const blankSides = blankComparisonSides(expressionWithRefs, context);
  const erroredRefs: { start: number; code: SpreadsheetErrorCode }[] = [];
  expr = substituteCellRefs(expr, cellRefs, (ref, start) => {
    if (standsAloneInConcat(expressionWithRefs, start, start + ref.length) && context.isCellEmpty?.(ref)) return '""';
    const value = context.getCellValue(ref);
    // A referenced cell holding an error poisons the whole expression:
    // rendering it would produce `"#DIV/0!"+1` garbage, so propagate the error
    // instead of substituting it (#2359, Excel behaviour). A typed cell whose
    // text spells an error counts too (Excel stores it as the error); a formula's
    // text answer `="#N/A"` is text.
    const code = cellErrorCode(value, isTypedCell(ref, context));
    if (code !== null) erroredRefs.unshift({ start, code });
    return renderOperand(value);
  });
  const [firstErroredRef] = erroredRefs;
  if (firstErroredRef) throw failureAt(expressionWithRefs, firstErroredRef.start, propagatedError(firstErroredRef.code), context);
  expr = blankElementCallsAsZero(expr);

  // Text beside an arithmetic operator is its number (`=B3-"06/01/2025"`), or the expression is #VALUE!. TRUE / FALSE there are 1 / 0.
  const readNumber = (text: string): number | null => numberFromText(text, context);
  const numericText = textOperandsAsNumbers(expr, readNumber);
  if (isSpreadsheetErrorValue(numericText)) throw failureAt(expr, nonNumericTextAt(expr, readNumber), propagatedError(numericText.code), context);
  expr = booleanOperandsAsNumbers(numericText);

  // Replace ^ with ** for exponentiation
  expr = caretToPow(expr);

  // A top-level comparison compares each side's value the way Excel does: text,
  // booleans and a `&` on a side included, `<>` included, a chain left to right.
  const comparison = splitTopLevelComparisons(expr);
  if (comparison) {
    const values = comparison.operands.map(comparisonOperandValue);
    const sidesMatch = blankSides?.length === values.length;
    if (values.every(isCellValue)) return foldComparisons(sidesMatch ? withBlankSides(values, blankSides) : values, comparison.operators);
  }

  const joined = evaluateConcat(expr);
  if (joined !== null) return joined;

  // A logical value alone, perhaps in brackets, is that value; in arithmetic TRUE reads as 1.
  const referencedBoolean = loneBoolean(expr);
  if (referencedBoolean !== null) return referencedBoolean;
  expr = booleansAsNumbers(expr);

  // Safely evaluate comparison expressions (e.g., 5=6, (5)>(6)). The allowlist
  // (numbers, `= != < > <= >=`, parens, whitespace) gates the evaluation. It is
  // a superset of the arithmetic allowlist, so a plain `1/0` is handled here —
  // evalValidatedExpression turns its Infinity into #DIV/0! (#2359).
  if (isSafeComparison(expr)) {
    return answeredAtRoot(expr, evalValidatedExpression(rewriteComparisonEq(expr)), context);
  }

  // Safely evaluate arithmetic expressions (numbers, operators, parens,
  // whitespace, decimal points).
  if (isSafeArithmetic(expr)) {
    return answeredAtRoot(expr, evalValidatedExpression(expr), context);
  }

  return leftoverAnswer(expr);
}
