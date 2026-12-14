/**
 * Formula Evaluator
 *
 * Evaluates spreadsheet formulas including functions, cell references, and arithmetic
 */
import { type ReadAhead, emptyArgumentError, errorOfArgument, rangeReadingOf, readAheadFirst, refusesLogicalAhead } from "./argumentReadAhead";
import { bracketedOperand } from "./numberOperand";
import { answeredAtRoot, comparisonOperandValue, evalValidatedExpression, evaluateConcat } from "./validatedExpression";
import { argumentsAsReferences, blankAnswerFor, blankChosenBy, calledReferenceOf, referencedOperands } from "./answeredReferences";
import { blankComparisonSides, failureAt, formulaCaught, groupOutcome, isCellValue, loneReference, outcomeOf } from "./operandOutcomes";

import {
  type FunctionContext,
  type FunctionDefinition,
  CALL_NAMES,
  functionRegistry,
  errorElementsFor,
  handedArguments,
  isCallableName,
  isFunctionValueName,
  liftedOperands,
  answersChosenArgument,
  tooFewArgumentsError,
} from "./registry";
import { FUNCTION_NAME_SOURCE, nameStartBefore } from "./functionName";
import { BLANK_ELEMENT_CALL, blankElementRead, blankElementsAsZero, isBlankElement } from "./blankElement";

const SIMPLE_CALL = new RegExp(`^(${FUNCTION_NAME_SOURCE})\\((.*)\\)$`, "i");
const CALL_START = new RegExp(`^(${FUNCTION_NAME_SOURCE})\\(`, "i");
const FOLLOWS_NAME = new RegExp(String.raw`[${NAME_CHARACTERS}$]$`, "u");
import type { CellValue, FormulaValue } from "./types";
import { withDefinedNames } from "./definedNameExpansion";
import { recursionLimit } from "./recursionLimit";
import { normalizedValue, rowsOfRange, scalarOf } from "./cellArray";
import { answerKeepingOneCell, keepsOneCellAnswer } from "./oneCellTables";
import { finiteAnswer } from "./finiteAnswer";
import { argumentArrayOperands, arrayOperands } from "./arrayExpression";
import { matchCallOverArray } from "./arrayMatchType";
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
import { nameError, propagatedError, isFormulaError, undefinedNameError, type FormulaError } from "./formulaError";
import { advancedScan, type ScanPoint } from "./callScan";
import { leftoverAnswer } from "./leftoverExpression";
import { CALC_ERROR, isSpreadsheetErrorValue, SPILL_ERROR, spreadsheetError, VALUE_ERROR, type SpreadsheetErrorCode } from "./spreadsheet-errors";
import { refusesRangeAnswer } from "./hugeTableAnswer";
import { firstWrittenErrorAt, loneWrittenError } from "./errorLiterals";
import { failureAsValue } from "./argumentFailure";
import { cellErrorCode, isTypedCell } from "./cellError";
import { inlineLambdaCalls } from "./nameBinding";
import { calledValuesWritten, functionValueUsesWritten, isBareFunctionName } from "./functionValues";
import { spreadUnionArguments } from "./unionArguments";
import { isUnion } from "./referenceAreas";
import { chosenAnswer } from "./unionCalls";
import { indexCallReference, joinedAtRangeOperator, resolveReferenceCalls } from "./referenceCalls";
import { isSoleReference } from "./spillCandidate";
import { computedRangeError, errorAtRangeArgument, namesMissingSheet } from "./rangeArguments";
import { resolveChoiceRanges } from "./choiceRanges";
import { booleanOperandsAsNumbers, booleansAsNumbers, logicalLiteralsAsBooleans, loneBoolean } from "./logicalLiterals";
import { nonNumericTextAt, textOperandsAsNumbers } from "./textArithmetic";
import { endOfStringLiteral, findCellRefs, maskStringLiterals, parseFunctionArgs, renderOperand, substituteCellRefs } from "./expressionText";
import { evaluateCallOverArrays, evaluateOverArrays } from "./arrayEvaluation";
import { percentAsDivision } from "./percentOperator";
import { withoutUnaryPlus } from "./unaryPlus";
import { isLoneLiteral, literalText } from "./stringLiterals";
import type { EvaluatorContext } from "./evaluatorContext";
import { withRangeChainsBoundedInEvaluatorForm, withSheetsWrittenInEvaluatorForm } from "./evaluatorFormReading";
import { NAME_CHARACTERS } from "./nameCharacters";
import { besideRangeOperator, decidedRange, rangeAwaitsCall, type DecidedRange } from "./rangeOperandValues";

/** A MATCH call taken element by element, its match type written as it is read then (see arrayMatchType.ts). */
function matchOverArrayCall(funcName: string, argsStr: string, formula: string, context: EvaluatorContext): string | null {
  return matchCallOverArray({
    name: funcName,
    args: parseFunctionArgs(argsStr),
    liftsAt: (place) => argumentArrayOperands(formula, CALL_NAMES, [place]).length > 0,
    evaluate: failureAsValue(context.evaluateFormula),
  });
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
  const chosen = chosenAnswer(call, (text) => formulaCaught(text, context));
  if (chosen !== null && chosen.trim() !== call.trim()) return isSoleReference(chosen) ? chosen.trim() : calledReference(chosen, context);
  const resolved = resolveReferenceCalls(call, context);
  if (resolved !== call && isSoleReference(resolved)) return resolved;
  return indexCallReference(call, context, "area");
}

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

/** A call's arguments as the function is handed them, after the checks that refuse the call outright. */
function checkedArguments(normalizedFuncName: string, func: FunctionDefinition, argsStr: string, context: EvaluatorContext): string[] {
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
  return args;
}

/** What a function's handler reads the sheet and its arguments through. */
function handlerContextOf(normalizedFuncName: string, func: FunctionDefinition, context: EvaluatorContext, readAhead: ReadAhead): FunctionContext {
  const failsWhole = (arg: string): boolean => namesMissingSheet(arg, context.sheetNames);
  return {
    functionName: normalizedFuncName,
    getCellValue: context.getCellValue,
    getRangeValues: context.getRangeValues,
    getRangeValuesRaw: context.getRangeValuesRaw,
    getRangeValuesKeepingBlanks: context.getRangeValuesKeepingBlanks,
    getFilledRangeValues: context.getFilledRangeValues,
    getCriteriaRangeCells: context.getCriteriaRangeCells,
    getSparseRangeValues: context.getSparseRangeValues,
    getRowLocalExpression: context.getRowLocalExpression,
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
    refusesTable: func.asksSpillRoom === true ? context.refusesTable : undefined,
  };
}

/** A registered function's call, ready for its handler: made by the caller, so the handler adds no frame to a recursion. */
interface ReadyCall {
  name: string;
  func: FunctionDefinition;
  args: string[];
  handlerContext: FunctionContext;
}

/** A handler's answer as the call answers it: a table only from a function that may answer one. */
function calledAnswer({ name, func }: ReadyCall, result: FormulaValue, context: EvaluatorContext): FormulaValue {
  const answer = finiteAnswer(result);
  if (func.spills !== true && !answersChosenArgument(name)) return scalarOf(answer);
  return answerKeepingOneCell(answer, context.keepsOneCellTable === true && keepsOneCellAnswer(name));
}

/** A formula that is one call of a registered function (`SUM(A1:A3)`): answered, or its call made ready; undefined when it is not one. */
function simpleCallStep(formula: string, context: EvaluatorContext): { answer: FormulaValue } | { ready: ReadyCall } | undefined {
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
      const withReferences = referencedOperands(formula, lifted, context);
      if (withReferences !== formula) return { answer: evaluateKeepingBlanks(withReferences, context) };
      const matchOverArray = normalizedFuncName === "MATCH" && lifted.length > 0 ? matchOverArrayCall(funcName, argsStr, formula, context) : null;
      if (matchOverArray !== null) return { answer: evaluateKeepingBlanks(matchOverArray, context) };
      const liftedValue =
        lifted.length > 0
          ? evaluateCallOverArrays(formula, lifted, context, errorElementsFor(normalizedFuncName), blankAnswerFor(normalizedFuncName, context))
          : null;
      if (liftedValue !== null) return { answer: liftedValue };

      const args = checkedArguments(normalizedFuncName, func, argsStr, context);
      const readAhead: ReadAhead = new Map();
      if (refusesLogicalAhead(normalizedFuncName, args, context, readAhead)) return { answer: VALUE_ERROR };
      return { ready: { name: normalizedFuncName, func, args, handlerContext: handlerContextOf(normalizedFuncName, func, context, readAhead) } };
    }

    // A balanced `NAME(...)` spanning the whole formula whose NAME is not a
    // registered function is an unrecognized name — Excel's #NAME?. Surfacing
    // it here also stops the arithmetic path below from recursing on it forever
    // and leaving the literal text in the cell (#2359).
    if (isValidFunction && !func) {
      throw nameError(normalizedFuncName);
    }
  }
  return undefined;
}

/** Where a call's arguments end, past its closing bracket, and the bracket depth left there: 0 when it closes. */
function closingParenEnd(expr: string, argsStartIndex: number): { argsEndIndex: number; depth: number } {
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
  return { argsEndIndex, depth };
}

type CallStep = { answer: FormulaValue } | { expr: string; searchIndex: number };
interface Answered {
  answer: FormulaValue;
}
const isAnswered = (step: object): step is Answered => Object.hasOwn(step, "answer");
/** A call the scan has reached, for the evaluator to evaluate and send back its value. */
interface PendingCall {
  expr: string;
  fullMatch: string;
  funcStartIndex: number;
}

/** The call written at `funcStartIndex` evaluated: the expression with it written as its answer and where the scan goes on,
 *  or the formula's answer when the call decides it. */
function* calledAt(expr: string, funcStartIndex: number, argsEndIndex: number, context: EvaluatorContext): Generator<PendingCall, CallStep, CellValue> {
  const fullMatch = expr.substring(funcStartIndex, argsEndIndex);
  // A call answering an empty cell is written as its reference, read below as the cell is.
  const blankCell = blankChosenBy(fullMatch, context);
  if (blankCell !== null) {
    return { expr: expr.substring(0, funcStartIndex) + blankCell + expr.substring(argsEndIndex), searchIndex: funcStartIndex + blankCell.length };
  }
  // A value before a range operator fails the range before the call after it is evaluated.
  const decidedBefore = decidedRange(expr, funcStartIndex);
  if (decidedBefore !== undefined) throw rangeFailure(expr, decidedBefore, context);
  const operandReference = besideRangeOperator(expr, funcStartIndex, argsEndIndex) ? calledReference(fullMatch, context) : null;
  // With the call written as its reference, the formula is read afresh: it may now be a range, or an array over one.
  if (operandReference !== null)
    return {
      answer: evaluateKeepingBlanks(
        joinedAtRangeOperator(expr.substring(0, funcStartIndex), operandReference, expr.substring(argsEndIndex), context.currentSheet),
        context,
      ),
    };
  const result = yield { expr, fullMatch, funcStartIndex };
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
  // Continue from after the replacement
  return { expr: expr.substring(0, funcStartIndex) + replacement + expr.substring(argsEndIndex), searchIndex: funcStartIndex + replacement.length };
}

/** The expression with every call in it evaluated and written as its answer, or the formula's answer when a call decides it. */
function* callsEvaluated(formula: string, context: EvaluatorContext): Generator<PendingCall, Answered | { expr: string }, CellValue> {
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

    const { argsEndIndex, depth } = closingParenEnd(expr, argsStartIndex);

    if (depth === 0) {
      const step = yield* calledAt(expr, funcStartIndex, argsEndIndex, context);
      if (isAnswered(step)) return step;
      expr = step.expr;
      searchIndex = step.searchIndex;
    } else {
      searchIndex++;
    }
  }
  return { expr };
}

/** A formula past its calls, ready for its references to be read: answered when it decides itself, else its text
 *  with each bracketed part evaluated, the references in it, and the one reference it is, if it is nothing else. */
function referencesFound(formulaText: string, context: EvaluatorContext): { expr: string; cellRefs: ReturnType<typeof findCellRefs>; soleRef: string | null } {
  const decided = decidedRange(formulaText);
  if (decided !== undefined) throw rangeFailure(formulaText, decided, context);

  // An error written among the operands is the answer, as an errored call's is.
  const writtenError = firstWrittenErrorAt(formulaText);
  if (writtenError !== undefined) throw failureAt(formulaText, writtenError.at, propagatedError(writtenError.code), context);

  // A bracketed part is a value of its own, as a call is: `("a"="b")&"x"` joins the comparison's
  // answer, where the whole formula used to come back as its text.
  const expr = withGroupsEvaluated(formulaText, context);

  // Detection skips quoted string literals so a `"A1"` constant is not read as a reference.
  // A formula that is nothing but one reference (surrounding whitespace and brackets included) is read
  // as that cell's value: rendered into an expression, a text's escapes would survive into the result.
  return { expr, cellRefs: findCellRefs(expr), soleRef: loneReference(expr) };
}

/** The reader that writes each reference's value into `expr`, noting the errors it meets, and the blank sides of a comparison. */
function referenceReading(expr: string, context: EvaluatorContext) {
  const blankSides = blankComparisonSides(expr, context);
  const erroredRefs: { start: number; code: SpreadsheetErrorCode }[] = [];
  const read = (ref: string, start: number): string => {
    if (standsAloneInConcat(expr, start, start + ref.length) && context.isCellEmpty?.(ref)) return '""';
    const value = context.getCellValue(ref);
    // A referenced cell holding an error poisons the whole expression:
    // rendering it would produce `"#DIV/0!"+1` garbage, so propagate the error
    // instead of substituting it (#2359, Excel behaviour). A typed cell whose
    // text spells an error counts too (Excel stores it as the error); a formula's
    // text answer `="#N/A"` is text.
    const code = cellErrorCode(value, isTypedCell(ref, context));
    if (code !== null) erroredRefs.unshift({ start, code });
    return renderOperand(value);
  };
  return { expr, blankSides, erroredRefs, read };
}

/** The expression with its references read: the first errored reference is the answer, else blank elements read as 0. */
function readExpression(substituted: string, { expr, erroredRefs }: ReturnType<typeof referenceReading>, context: EvaluatorContext): string {
  const [firstErroredRef] = erroredRefs;
  if (firstErroredRef) throw failureAt(expr, firstErroredRef.start, propagatedError(firstErroredRef.code), context);
  return blankElementCallsAsZero(substituted);
}

/** An expression of values (its calls and references read in) answered as Excel's arithmetic, comparison and join do. */
function arithmeticAnswer(text: string, blankSides: boolean[] | null, context: EvaluatorContext): FormulaValue {
  let expr = text;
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

/** A formula answered by how it is written alone, reading nothing: a union, a lone string literal or a lone error. */
function writtenAnswer(trimmed: string): FormulaValue | undefined {
  // A union of references (`(A1,B1)`) has no value of its own: only a function that reads its areas can use it.
  if (isUnion(trimmed)) return VALUE_ERROR;
  if (isLoneLiteral(trimmed)) return literalText(trimmed);
  const loneError = loneWrittenError(trimmed);
  return loneError === undefined ? undefined : spreadsheetError(loneError);
}

/** `evaluateKeepingBlanks` past the defined names, which are written in. */
function evaluateNamed(writtenFormula: string, context: EvaluatorContext): FormulaValue {
  // A LAMBDA called where it is written (`LAMBDA(x, x*2)(3)`) is its body over the arguments.
  const sheetOnce = withSheetsWrittenInEvaluatorForm(writtenFormula, context.currentSheet ?? null);
  const inlined = withFunctionValuesWritten(sheetOnce);
  // A function's name written alone is the function as a value, which a cell cannot show (Excel's #CALC!).
  if (isBareFunctionName(inlined, isFunctionValueName)) return CALC_ERROR;
  // OFFSET and INDIRECT name a reference: each call is replaced by it before anything reads the formula.
  const resolved = withRangeChainsBoundedInEvaluatorForm(resolveReferenceCalls(resolveChoiceRanges(inlined, context), context, calledReferenceOf(context)));
  const referenced = spreadUnionArguments(resolved, (call) => chosenAnswer(call, (text) => formulaCaught(text, context)));
  // TRUE written in the formula reads as a logical cell does from here on, `10%` as 0.1, and a unary `+` is dropped.
  const formula = percentAsDivision(logicalLiteralsAsBooleans(withoutUnaryPlus(referenced)));
  // A formula that is one string literal is its text. Only one: `"a"="b"` also
  // starts and ends with a quote, and is a comparison.
  const trimmed = formula.trim();
  const written = writtenAnswer(trimmed);
  if (written !== undefined) return written;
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

  const simpleCall = simpleCallStep(formula, context);
  if (simpleCall !== undefined) {
    if (isAnswered(simpleCall)) return simpleCall.answer;
    // The handler is called here, not in a helper: a formula chain recurses through this frame.
    const { ready } = simpleCall;
    return calledAnswer(ready, ready.func.handler(ready.args, ready.handlerContext), context);
  }

  // An expression over arrays (`A1:A3*2`, `{1,2}&"x"`) answers a table, element by element.
  // A range waiting on a call's answer is no array: the calls are evaluated in turn below and the range then decided.
  const operands = rangeAwaitsCall(formula) ? [] : arrayOperands(formula, CALL_NAMES);
  if (operands.length > 0) {
    const withReferences = referencedOperands(formula, operands, context);
    if (withReferences !== formula) return evaluateKeepingBlanks(withReferences, context);
    return evaluateOverArrays(formula, operands, context);
  }

  const calls = callsEvaluated(formula, context);
  // Each call is evaluated here, not in the scan: a formula chain recurses through this frame.
  let scanned = calls.next();
  while (scanned.done !== true) scanned = calls.next(callValue(scanned.value.expr, scanned.value.fullMatch, scanned.value.funcStartIndex, context));
  if (isAnswered(scanned.value)) return scanned.value.answer;
  const found = referencesFound(scanned.value.expr, context);
  // The cells are read here, not in a helper: a formula chain recurses through these reads.
  if (found.soleRef !== null) return context.getCellValue(found.soleRef);
  const reading = referenceReading(found.expr, context);
  const substituted = substituteCellRefs(found.expr, found.cellRefs, reading.read);
  return arithmeticAnswer(readExpression(substituted, reading, context), reading.blankSides, context);
}
