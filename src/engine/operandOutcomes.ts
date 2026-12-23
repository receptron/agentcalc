/**
 * What an operand or a part of a formula evaluates to with its failure caught as an error value, and the
 * error a formula answers when an operand fails.
 */
import type { CellValue, FormulaValue } from "./types";
import { scalarOf } from "./cellArray";
import { numberFromText } from "./numericCoercion";
import { isBlankElementOperand } from "./blankOperands";
import { splitTopLevelComparisons } from "./textComparison";
import { stripOuterParens } from "./outerParens";
import { invalidRefError, propagatedError, isFormulaError, type FormulaError } from "./formulaError";
import { missingSheetOperand } from "./missingSheetOperands";
import { isSpreadsheetErrorValue, spreadsheetError, type SpreadsheetErrorCode } from "./spreadsheet-errors";
import { errorAnsweredAt } from "./errorOrder";
import { failureAsValue } from "./argumentFailure";
import { cellErrorCode, isTypedCell } from "./cellError";
import { findCellRefs } from "./expressionText";
import type { EvaluatorContext } from "./evaluatorContext";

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
 *  the operands to its left first, and the first of them that errors decides (`=1/0+NA()`), unless an
 *  operand names a sheet the workbook lacks, which is #REF! on either side (`=NA()+Missing!B1`). */
function failureAt(expr: string, at: number, failure: FormulaError, context: EvaluatorContext): FormulaError {
  const missing = missingSheetOperand(expr, context.sheetNames);
  if (missing !== undefined) return invalidRefError(missing);
  const answered = errorAnsweredAt(expr, at, failure.display, {
    evaluate: (operand) => operandValueCaught(operand, context),
    isNumberText: (text) => numberFromText(text, context) !== null,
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
function readOutcome(text: string, read: (text: string) => FormulaValue): FormulaValue {
  try {
    return read(text);
  } catch (failure) {
    return isFormulaError(failure) ? spreadsheetError(failure.display) : spreadsheetError("#ERROR!");
  }
}

const outcomeOf = (text: string, context: EvaluatorContext): FormulaValue => readOutcome(text, context.evaluateFormula);

/** What `text` evaluates to, a table kept whole (`A1:A3*1` is its three values, not one of them), with
 *  any failure as an error value. */
const tableOutcomeOf = (text: string, context: EvaluatorContext): FormulaValue => readOutcome(text, context.evaluateValue ?? context.evaluateFormula);

export { blankComparisonSides, failureAt, formulaCaught, groupOutcome, isCellValue, loneReference, operandErrorCode, outcomeOf, readOutcome, tableOutcomeOf };
