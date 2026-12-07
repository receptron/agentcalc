/**
 * Formula Evaluator
 *
 * Evaluates spreadsheet formulas including functions, cell references, and arithmetic
 */

import {
  CALL_NAMES,
  functionRegistry,
  errorElementsFor,
  handedArguments,
  isCallableName,
  isFunctionValueName,
  liftedOperands,
  answersChosenArgument,
  answersTable,
  tooFewArgumentsError,
} from "./registry";
import { FUNCTION_NAME_SOURCE, nameStartBefore } from "./functionName";
import { BLANK_ELEMENT_CALL, blankElementRead, blankElementsAsZero, isBlankElement } from "./blankElement";

const SIMPLE_CALL = new RegExp(`^(${FUNCTION_NAME_SOURCE})\\((.*)\\)$`, "i");
const CALL_START = new RegExp(`^(${FUNCTION_NAME_SOURCE})\\(`, "i");
const LEFTOVER_NAME = new RegExp(NAME_SOURCE, "u");
const FOLLOWS_NAME = new RegExp(String.raw`[${NAME_CHARACTERS}$]$`, "u");
import type { CellValue, FormulaValue } from "./types";
import { normalizedValue, rowsOfRange, scalarOf } from "./cellArray";
import { answerKeepingOneCell, keepsOneCellAnswer } from "./oneCellTables";
import { finiteAnswer } from "./finiteAnswer";
import { argumentArrayOperands, arrayOperands, type ArrayOperand } from "./arrayExpression";
import { matchCallOverArray } from "./arrayMatchType";
import { isSoleRangeReference, isSoleReference } from "./spillCandidate";
import { dayFirst, numberFromText } from "./numericCoercion";
import { concatOperands, concatToSum, topLevelGroups } from "./concatPrecedence";
import { isEscapedAt } from "./escapes";
import { blankElementCallsAsZero, isBlankElementOperand, withBlankSides } from "./blankOperands";
import { caretToPow, rewriteComparisonEq, isSafeArithmetic, isSafeComparison, separateRepeatedSigns } from "./translateFormula";
import { foldComparisons, splitTopLevelComparisons } from "./textComparison";
import { standsAloneInConcat } from "./concatOperand";
import { stripOuterParens } from "./condition";
import { closesBeforeEnd } from "./callExtent";
import { emptyArgumentsAsRead, isToolPakFunction, refusedEmptyArgument } from "./emptyArgumentRefusal";
import { refusesLogicalArgument, takesArrayAt, type ArgumentReading } from "./toolpakLogicalRefusal";
import { errorFreeArrayConstant } from "./errorFreeArrayConstant";
import { divZeroError, unknownError, nameError, propagatedError, isFormulaError, undefinedNameError, type FormulaError } from "./formulaError";
import { POWER_CALL, powerOperator } from "./powerOperator";
import { CUT_CALL, JOIN_CALL, joinOperator } from "./joinOperator";
import { cutToTextCap } from "./textLengthCap";
import { arithmeticOutcome } from "./arithmeticOrder";
import { snappedAtRoot } from "./rootSnap";
import { CALC_ERROR, isSpreadsheetErrorValue, SPILL_ERROR, spreadsheetError, VALUE_ERROR, type SpreadsheetErrorCode } from "./spreadsheet-errors";
import { refusesRangeAnswer } from "./hugeTableAnswer";
import { firstWrittenErrorAt, loneWrittenError } from "./errorLiterals";
import { errorAnsweredAt } from "./errorOrder";
import { failureAsValue } from "./argumentFailure";
import { cellErrorCode, isTypedCell } from "./cellError";
import { inlineLambdaCalls } from "./nameBinding";
import { DEFERRED_CALL } from "./boundNames";
import { calledValuesWritten, functionValueUsesWritten, isBareFunctionName } from "./functionValues";
import { spreadUnionArguments } from "./unionArguments";
import { isUnion } from "./referenceAreas";
import { callParts, chosenAnswer, letWrittenInPlace, type ReferenceOf } from "./unionCalls";
import { alikeReferenceOf } from "./functions/chosenArgument";
import { blankChosen, letEvaluatesAlike, soleCell } from "./blankChoice";
import { evaluatesAlike } from "./answersAlike";
import { holdsOffsetOfCalculation, resolveReferenceCalls } from "./referenceCalls";
import { withRangeChainsBounded, type ChainSheets } from "./rangeChainBounds";
import { sameSheetName } from "./sheetNames";
import { computedRangeError, errorAtRangeArgument, mayNameReference, namesMissingSheet, type RangeReading } from "./rangeArguments";
import { resolveChoiceRanges } from "./choiceRanges";
import { booleanOperandsAsNumbers, booleansAsNumbers, logicalLiteralsAsBooleans, loneBoolean } from "./logicalLiterals";
import { nonNumericTextAt, textOperandsAsNumbers } from "./textArithmetic";
import {
  endOfStringLiteral,
  findCellRefs,
  isSafeConcatExpression,
  maskStringLiterals,
  parseFunctionArgs,
  renderOperand,
  substituteCellRefs,
} from "./expressionText";
import { evaluateCallOverArrays, evaluateOverArrays, type BlankAnswer } from "./arrayEvaluation";
import { percentAsDivision } from "./percentOperator";
import { withoutNegativeZero } from "./negativeZero";
import { withoutUnaryPlus } from "./unaryPlus";
import { isLoneLiteral, literalText } from "./stringLiterals";
import type { EvaluatorContext } from "./evaluatorContext";
import { withoutReferenceBrackets } from "./bracketedReference";
import { withSheetNamedOnceAtEnds } from "./sheetRangeEnds";
import { NAME_CHARACTERS, NAME_SOURCE } from "./nameCharacters";

/** What an arithmetic expression answers operator by operator (`=1/0+(-1)^0.5` is #DIV/0!,
 *  `=1E300*1E300` #NUM!, `=EXP(-720)*1` 0), or `fallback` when it is not one arithmeticOutcome reads. */
function orderedAnswer(jsExpr: string, fallback: number | FormulaError): number {
  const outcome = arithmeticOutcome(jsExpr) ?? fallback;
  if (typeof outcome === "number") return outcome;
  if (isFormulaError(outcome)) throw outcome;
  throw outcome.code === "#DIV/0!" ? divZeroError() : propagatedError(outcome.code);
}

/** A cell formula's answer, its outermost `+`/`-` snapped where it cancels (rootSnap.ts); `expr` is the whole
 *  formula with every value written in. A part of a formula is answered as it is. */
function answeredAtRoot(expr: string, value: CellValue, context: EvaluatorContext): CellValue {
  const atRoot = context.rootEvaluation !== undefined && typeof value === "number" && isSafeArithmetic(expr);
  return atRoot ? snappedAtRoot(expr, value) : value;
}

/** Run `new Function` on an expression the callers have already gated with a
 *  character allowlist. A JS parse/eval failure becomes #ERROR! — a genuinely
 *  broken formula that used to be swallowed into a bare string (#2359). A number
 *  answer is taken operator by operator, which JavaScript's Infinity and NaN do
 *  not tell apart: a division by zero is #DIV/0!, an overflow #NUM!, the first one met wins. */
function evalValidatedExpression(jsExpr: string): CellValue {
  let result: unknown;
  try {
    // eslint-disable -- sonarjs/code-eval
    result = new Function(POWER_CALL, JOIN_CALL, CUT_CALL, `return (${separateRepeatedSigns(jsExpr)})`)(powerOperator, joinOperator, cutToTextCap);
  } catch (error) {
    if (isFormulaError(error)) return withoutNegativeZero(orderedAnswer(jsExpr, error));
    throw unknownError();
  }
  if (typeof result === "number") return withoutNegativeZero(orderedAnswer(jsExpr, Number.isFinite(result) ? result : divZeroError()));
  if (typeof result === "string" || typeof result === "boolean") return result;
  throw unknownError();
}

/** A `&` expression joined with Excel's precedence, or null when it holds no `&` or its structure
 *  is not safe to run. The STRUCTURE is validated with literals masked — a literal may hold any
 *  character, so masking is what lets `=A1&"!"` and escaped operands through while still
 *  rejecting a genuinely unsafe expression. Numbers and booleans join too (`=A1&B1` with two
 *  numbers is "23", not 5), so a `&` is enough; the expression need not hold a quoted string. */
function evaluateConcat(expr: string): CellValue | null {
  if (!expr.includes("&")) return null;
  const result = concatToSum(expr);
  if (!isSafeConcatExpression(result)) return null;
  // An arithmetic operand answers like an expression of its own: 1/0 is #DIV/0!.
  concatOperands(expr).filter(isSafeArithmetic).forEach(evalValidatedExpression);
  return evalValidatedExpression(result);
}

const BOOLEAN_OPERAND = /^\(*\s*(true|false)\s*\)*$/i;

/** One side of a comparison as a value, or null when it is not one this evaluator can read — the
 *  whole formula then comes back as its text, as it did before comparisons took text. */
function comparisonOperandValue(operand: string): CellValue | null {
  const booleanWord = BOOLEAN_OPERAND.exec(operand)?.[1];
  if (booleanWord !== undefined) return booleanWord.toLowerCase() === "true";
  const joined = evaluateConcat(operand);
  if (joined !== null) return joined;
  // A literal may come wrapped, `("a")` or a text cell as `(A1)`; brackets that wrap all of it change nothing.
  if (isSafeArithmetic(operand) || isLoneLiteral(stripOuterParens(operand))) return evalValidatedExpression(operand);
  return null;
}

const isCellValue = (value: CellValue | null): value is CellValue => value !== null;

/** For each side of a top-level comparison, whether it is nothing but a reference to a blank
 *  cell. Read before the substitution, which reads a blank as 0; null without a comparison. */
function blankComparisonSides(expr: string, context: EvaluatorContext): boolean[] | null {
  const comparison = splitTopLevelComparisons(expr);
  const isCellEmpty = context.isCellEmpty;
  if (!comparison || !isCellEmpty) return null;
  return comparison.operands.map((operand) => {
    const ref = loneReference(operand);
    return (ref !== null && isCellEmpty(ref)) || isBlankElementOperand(operand);
  });
}

/** The reference an operand is, perhaps in brackets, or null when it is anything more. */
function loneReference(operand: string): string | null {
  const inner = stripOuterParens(operand).trim();
  const [only, ...rest] = findCellRefs(inner);
  return only && rest.length === 0 && only.start === 0 && only.ref.length === inner.length ? only.ref : null;
}

/** What `text` evaluates to, a table included, a failed calculation as its error value. */
function formulaCaught(text: string, context: EvaluatorContext): FormulaValue {
  return failureAsValue(context.evaluateFormula)(text);
}

/** The value of `text`, a failed calculation as its error value. */
function valueCaught(text: string, context: EvaluatorContext): CellValue {
  try {
    return scalarOf(context.evaluateFormula(text));
  } catch (failure) {
    if (isFormulaError(failure)) return spreadsheetError(failure.display);
    throw failure;
  }
}

/** The error an operand's value is; text spelling one counts only from a lone reference to a typed cell. */
function operandErrorCode(operand: string, value: FormulaValue, context: EvaluatorContext): SpreadsheetErrorCode | null {
  return cellErrorCode(value, isTypedCell(loneReference(operand), context));
}

/** The value of an operand to the left of an error; a lone reference to a typed `#N/A` is that error. */
function operandValueCaught(operand: string, context: EvaluatorContext): CellValue {
  const value = valueCaught(operand, context);
  const code = operandErrorCode(operand, value, context);
  return code === null ? value : spreadsheetError(code);
}

/** What to throw when the operand written at `at` in `expr` fails with `failure`: Excel evaluates
 *  the operands to its left first, and the first of them that errors decides (`=1/0+NA()`). */
function failureAt(expr: string, at: number, failure: FormulaError, context: EvaluatorContext): FormulaError {
  const answered = errorAnsweredAt(expr, at, failure.display, {
    evaluate: (operand) => operandValueCaught(operand, context),
    isNumberText: (text) => numberFromText(text, dayFirst(context)) !== null,
  });
  return answered === failure.display ? failure : propagatedError(answered);
}

/** The value of the bracketed part from `open` to `close`, its failure caught. */
function groupOutcome(expr: string, open: number, close: number, context: EvaluatorContext): CellValue | FormulaError {
  try {
    const value = context.evaluateFormula(expr.slice(open + 1, close));
    return isSpreadsheetErrorValue(value) ? propagatedError(value.code) : value;
  } catch (failure) {
    if (isFormulaError(failure)) return failure;
    throw failure;
  }
}

/** What `text` evaluates to with any failure as an error value: a lookahead must never fail where the
 *  call itself would be caught (`ISBLANK(IFS(TRUE,B1,TRUE))`). */
function outcomeOf(text: string, context: EvaluatorContext): FormulaValue {
  try {
    return context.evaluateFormula(text);
  } catch (failure) {
    return isFormulaError(failure) ? spreadsheetError(failure.display) : spreadsheetError("#ERROR!");
  }
}

/** What `text` evaluates to, a table kept whole (`A1:A3*1` is its three values, not one of them), with
 *  any failure as an error value. */
function tableOutcomeOf(text: string, context: EvaluatorContext): FormulaValue {
  if (!context.evaluateValue) return outcomeOf(text, context);
  try {
    return context.evaluateValue(text);
  } catch (failure) {
    return isFormulaError(failure) ? spreadsheetError(failure.display) : spreadsheetError("#ERROR!");
  }
}

/** The empty cell the choosing call `text` answers, as its reference, or null (blankChoice.ts). */
function blankChosenBy(text: string, context: EvaluatorContext): string | null {
  const isCellEmpty = context.isCellEmpty;
  if (!isCellEmpty) return null;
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

const LOOKUP_CALL = /^(?:INDEX|XLOOKUP)\s*\(/i;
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
  return reference !== null && isSoleReference(reference) ? reference : null;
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
  return operands.reduceRight((text, { kind, start, end }) => {
    const whole = start === 0 && end === formula.length;
    const reference = kind !== "call" || whole ? null : referenceAnsweredBy(formula.slice(start, end), context);
    return reference === null ? text : text.slice(0, start) + reference + text.slice(end);
  }, formula);
}

/** A MATCH call taken element by element, its match type written as it is read then (see arrayMatchType.ts). */
function matchOverArrayCall(funcName: string, argsStr: string, formula: string, context: EvaluatorContext): string | null {
  return matchCallOverArray({
    name: funcName,
    args: parseFunctionArgs(argsStr),
    liftsAt: (place) => argumentArrayOperands(formula, CALL_NAMES, [place]).length > 0,
    evaluate: failureAsValue(context.evaluateFormula),
  });
}

// These evaluate an argument only when they need it, so one is never evaluated ahead for them.
const READS_ARGUMENTS_WHEN_NEEDED = new Set(["LET", "LAMBDA", DEFERRED_CALL]);

/** A function's arguments, a choosing call that answers a reference handed over as that reference, as
 *  Excel hands it (`LEN(IF(TRUE,D1))` reads D1 as written, `COUNTIF(IF(TRUE,A1),">0")` reads A1). */
function argumentsAsReferences(name: string, args: string[], context: EvaluatorContext): string[] {
  if (answersChosenArgument(name) || READS_ARGUMENTS_WHEN_NEEDED.has(name)) return args;
  return args.map(withoutReferenceBrackets).map((arg) => referenceAnsweredBy(arg, context) ?? arg);
}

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
const rangeReadingOf = (context: EvaluatorContext): RangeReading => ({
  referenceOf: boundReferenceOf(context),
  decidedAhead: (arg) => evaluatesAlike(arg, (name) => functionRegistry.isBuiltIn(name)) && !holdsOffsetOfCalculation(arg),
  evaluate: (arg) => tableOutcomeOf(arg, context),
  sheetNames: context.sheetNames,
});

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

/** The sheets a range chain completed by a resolved call may name. */
const chainSheetsOf = (context: EvaluatorContext): ChainSheets => ({
  own: context.currentSheet ?? null,
  isSheetName: (name) => context.sheetNames?.some((sheet) => sameSheetName(sheet, name)) ?? false,
});

export const evaluateFormula = (writtenFormula: string, context: EvaluatorContext): FormulaValue =>
  blankElementsAsZero(evaluateKeepingBlanks(writtenFormula, context));

/** A formula's value as `evaluateFormula` answers it, an array's blank elements kept (blankElement.ts):
 *  only for the readers that tell one from a 0. */
export function evaluateKeepingBlanks(writtenFormula: string, context: EvaluatorContext): FormulaValue {
  // A LAMBDA called where it is written (`LAMBDA(x, x*2)(3)`) is its body over the arguments.
  const sheetOnce = withSheetNamedOnceAtEnds(writtenFormula);
  const inlined = withFunctionValuesWritten(sheetOnce);
  // A function's name written alone is the function as a value, which a cell cannot show (Excel's #CALC!).
  if (isBareFunctionName(inlined, isFunctionValueName)) return CALC_ERROR;
  // OFFSET and INDIRECT name a reference: each call is replaced by it before anything reads the formula.
  const resolved = withRangeChainsBounded(resolveReferenceCalls(resolveChoiceRanges(inlined, context), context), chainSheetsOf(context));
  const referenced = spreadUnionArguments(resolved, (call) => chosenAnswer(call, (text) => formulaCaught(text, context)));
  // TRUE written in the formula reads as a logical cell does from here on, `10%` as 0.1, and a unary `+` is dropped.
  const formula = percentAsDivision(logicalLiteralsAsBooleans(withoutUnaryPlus(referenced)));
  // A formula that is one string literal is its text. Only one: `"a"="b"` also
  // starts and ends with a quote, and is a comparison.
  const trimmed = formula.trim();
  // A union of references (`(A1,B1)`) has no value of its own: only a function that reads its areas can use it.
  if (isUnion(trimmed)) return VALUE_ERROR;
  if (isLoneLiteral(trimmed)) return literalText(trimmed);

  const loneError = loneWrittenError(trimmed);
  if (loneError !== undefined) return spreadsheetError(loneError);

  // A formula that is a range and nothing else, perhaps in brackets, answers its cells, each as `=A1` reads it.
  const range = stripOuterParens(trimmed);
  if (isSoleRangeReference(range)) {
    if (refusesRangeAnswer(range, context)) return SPILL_ERROR;
    const cells = (context.getRangeValuesRaw ? rowsOfRange(range, context.getRangeValuesRaw) : null) ?? context.getRangeGrid?.(range);
    if (cells) return normalizedValue(cells);
  }

  // Check if it's a SIMPLE function call (not a complex expression)
  // We need to ensure the formula is JUST a function, not "FUNC(...) + something"
  const [, funcName, argsStr] = formula.match(SIMPLE_CALL) ?? [];
  if (funcName !== undefined && argsStr !== undefined && isCallableName(funcName)) {
    const isValidFunction = !closesBeforeEnd(argsStr);

    // Normalize function name to uppercase for registry lookup
    const normalizedFuncName = funcName.toUpperCase();
    const func = functionRegistry.get(normalizedFuncName);

    if (func && isValidFunction) {
      // Given an array where it takes one value, it answers element by element (`ABS(A1:A3)`).
      const lifted = liftedOperands(normalizedFuncName, formula);
      const referenced = referencedOperands(formula, lifted, context);
      if (referenced !== formula) return evaluateKeepingBlanks(referenced, context);
      const matchOverArray = normalizedFuncName === "MATCH" && lifted.length > 0 ? matchOverArrayCall(funcName, argsStr, formula, context) : null;
      if (matchOverArray !== null) return evaluateKeepingBlanks(matchOverArray, context);
      const liftedValue =
        lifted.length > 0
          ? evaluateCallOverArrays(formula, lifted, context, errorElementsFor(normalizedFuncName), blankAnswerFor(normalizedFuncName, context))
          : null;
      if (liftedValue !== null) return liftedValue;

      const writtenArgs = parseFunctionArgs(argsStr);
      const refusedEmpty = refusedEmptyArgument(normalizedFuncName, writtenArgs, func.minArgs ?? 0);
      if (refusedEmpty !== undefined) throw emptyArgumentError(writtenArgs.slice(0, refusedEmpty), context);
      const args = argumentsAsReferences(normalizedFuncName, handedArguments(emptyArgumentsAsRead(normalizedFuncName, writtenArgs), func), context);

      // Validate argument count
      if (func.minArgs !== undefined && args.length < func.minArgs) {
        throw tooFewArgumentsError(normalizedFuncName, func.minArgs);
      }
      if (func.maxArgs !== undefined && args.length > func.maxArgs) {
        throw new Error(`${normalizedFuncName} accepts at most ${func.maxArgs} argument${func.maxArgs !== 1 ? "s" : ""}`);
      }
      const reading = rangeReadingOf(context);
      const rangeError = errorAtRangeArgument(
        normalizedFuncName,
        args,
        (arg) => errorOfArgument(arg, context),
        (arg) => computedRangeError(arg, reading),
      );
      if (rangeError !== undefined) throw propagatedError(rangeError);
      const readAhead: ReadAhead = new Map();
      const failsWhole = (arg: string): boolean => namesMissingSheet(arg, context.sheetNames);
      if (refusesLogicalAhead(normalizedFuncName, args, context, readAhead)) return VALUE_ERROR;

      // Execute function with context. Only a function that says it may answer a table answers one.
      const result = finiteAnswer(
        func.handler(args, {
          functionName: normalizedFuncName,
          getCellValue: context.getCellValue,
          getRangeValues: context.getRangeValues,
          getRangeValuesRaw: context.getRangeValuesRaw,
          getRangeValuesKeepingBlanks: context.getRangeValuesKeepingBlanks,
          getFilledRangeValues: context.getFilledRangeValues,
          getCriteriaRangeCells: context.getCriteriaRangeCells,
          getSparseRangeValues: context.getSparseRangeValues,
          countFilledCells: context.countFilledCells,
          evaluateFormula: readAheadFirst(readAhead, failureAsValue(context.evaluateFormula, failsWhole)),
          evaluateValue: context.evaluateValue && failureAsValue(context.evaluateValue, failsWhole),
          evaluateKeepingBlanks: context.evaluateKeepingBlanks && failureAsValue(context.evaluateKeepingBlanks, failsWhole),
          getCalledTableKeepingBlanks: context.getCalledTableKeepingBlanks,
          getRangeNumbersKeepingBlanks: context.getRangeNumbersKeepingBlanks,
          evaluateTable: context.evaluateTable && failureAsValue(context.evaluateTable, failsWhole),
          evaluateTableKeepingBlanks: context.evaluateTableKeepingBlanks && failureAsValue(context.evaluateTableKeepingBlanks, failsWhole),
          evaluateOrFail: readAheadFirst(readAhead, context.evaluateFormula),
          getRangeGrid: context.getRangeGrid,
          valueOnlyRange: context.valueOnlyRange,
          isCellEmpty: context.isCellEmpty,
          isBlankReference: (arg) => {
            const ref = loneReference(arg);
            return ref !== null && context.isCellEmpty?.(ref) === true;
          },
          preferDDMMYYYY: context.preferDDMMYYYY,
          currentCell: context.currentCell,
          currentSheet: context.currentSheet,
          cellFormula: context.cellFormula,
          answeringFormula: context.answeringFormula,
          cellFormat: context.cellFormat,
          shownFormatAt: context.shownFormatAt,
          sheetNames: context.sheetNames,
          spillAreaOf: context.spillAreaOf,
          drawSparkline: context.drawSparkline,
          refusesTable: func.asksSpillRoom === true ? context.refusesTable : undefined,
        }),
      );
      if (func.spills !== true && !answersChosenArgument(normalizedFuncName)) return scalarOf(result);
      return answerKeepingOneCell(result, context.keepsOneCellTable === true && keepsOneCellAnswer(normalizedFuncName));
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
  const operands = arrayOperands(formula, CALL_NAMES);
  if (operands.length > 0) {
    const referenced = referencedOperands(formula, operands, context);
    if (referenced !== formula) return evaluateKeepingBlanks(referenced, context);
    return evaluateOverArrays(formula, operands, context);
  }

  // Handle simple arithmetic expressions with cell references
  // First, replace any function calls within the expression
  let expr = formula;

  // Find and evaluate function calls (e.g., TODAY(), SUM(A1:A10), LOWER(A1), etc.)
  // Use a simpler approach: find function names followed by parentheses
  // and manually parse the matching closing parenthesis
  let searchIndex = 0;
  const maxIterations = 100; // Prevent infinite loops
  let iterations = 0;

  while (searchIndex < expr.length && iterations < maxIterations) {
    iterations++;
    // A call written inside a string literal is text, not a call.
    if (expr[searchIndex] === '"' || expr[searchIndex] === "'") {
      searchIndex = endOfStringLiteral(expr, searchIndex);
      continue;
    }
    const [, funcName] = expr.substring(searchIndex).match(CALL_START) ?? [];
    const nameStart = funcName === undefined ? searchIndex : nameStartBefore(expr, searchIndex);
    if (nameStart < searchIndex) throw undefinedNameError(expr.slice(nameStart, searchIndex + (funcName ?? "").length));
    if (funcName === undefined || !isCallableName(funcName)) {
      // No more functions found, move to next character
      searchIndex++;
      if (searchIndex >= expr.length) break;
      continue;
    }

    const funcStartIndex = searchIndex;
    const argsStartIndex = searchIndex + funcName.length + 1;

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
      // A call answering an empty cell is written as its reference, read below as the cell is.
      const blankCell = blankChosenBy(fullMatch, context);
      if (blankCell !== null) {
        expr = expr.substring(0, funcStartIndex) + blankCell + expr.substring(argsEndIndex);
        searchIndex = funcStartIndex + blankCell.length;
        continue;
      }
      const result = callValue(expr, fullMatch, funcStartIndex, context);
      // A nested call that errored poisons the expression the same way an
      // errored reference does — substituting it produced `"#NUM!"+1` text.
      // Only the error VALUE counts: text that merely spells an error (CONCAT)
      // is an ordinary operand.
      if (isSpreadsheetErrorValue(result)) throw failureAt(expr, funcStartIndex, propagatedError(result.code), context);
      // A string result is rendered like a cell's text, escapes included — wrapped
      // in bare quotes, a result holding `"` or ending in `\` broke the expression.
      // Numbers and booleans are wrapped in parentheses.
      // A blank element stays written as its call until the comparison sides are read (blankOperands.ts).
      const replacement = isBlankElement(result) ? BLANK_ELEMENT_CALL : typeof result === "string" ? renderOperand(result) : `(${result})`;
      expr = expr.substring(0, funcStartIndex) + replacement + expr.substring(argsEndIndex);
      // Continue from after the replacement
      searchIndex = funcStartIndex + replacement.length;
    } else {
      searchIndex++;
    }
  }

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
  const readNumber = (text: string): number | null => numberFromText(text, dayFirst(context));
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

  // If the final expression is a quoted string literal, unwrap it
  const trimmedExpr = expr.trim();
  if ((trimmedExpr.startsWith('"') && trimmedExpr.endsWith('"')) || (trimmedExpr.startsWith("'") && trimmedExpr.endsWith("'"))) {
    return literalText(trimmedExpr);
  }

  // A name still standing here is one nothing resolved (no function, reference or bound name): Excel's #NAME?.
  const leftoverName = LEFTOVER_NAME.exec(maskStringLiterals(expr))?.[0];
  if (leftoverName !== undefined) throw undefinedNameError(leftoverName);

  return expr; // Return processed expression (with cell refs replaced, etc.)
}
