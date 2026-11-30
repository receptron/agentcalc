/**
 * OFFSET and INDIRECT answer a reference, so each call is replaced by the reference it names before
 * the formula is evaluated (`SUM(OFFSET(A1,1,0,2,1))` → `SUM(A2:A3)`): every function then reads a
 * real reference, ROW and blanks included. The calculator evaluates on demand and keeps no
 * dependency graph, so a reference worked out here is read fresh, its circular reads guarded as any.
 */

import { parseFunctionArgs } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
import { stripOuterParens } from "./condition";
import { isSoleReference } from "./spillCandidate";
import { numberOrError } from "./registry";
import { logicalOf } from "./logicalValues";
import { isSpreadsheetErrorValue, REF_ERROR, spreadsheetError, VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";
import { isFormulaError } from "./formulaError";
import type { CellValue } from "./types";
import { indirectBounds, indirectWholeText, offsetBounds, referenceBounds, referenceText } from "./referenceArithmetic";
import type { EvaluatorContext } from "./evaluatorContext";

const REFERENCE_CALL = /(?<![\w.$])(OFFSET|INDIRECT)\s*\(/gi;
const NAMES_A_REFERENCE_CALL = /\b(?:OFFSET|INDIRECT)\s*\(/i;
// A LET or LAMBDA binds names a reference call may use (`LET(x,A1:A3,OFFSET(x,1,0))`), and an IF,
// IFS, IFERROR, IFNA, CHOOSE or SWITCH evaluates only some of its arguments: resolving a call there
// up front would read what a branch not taken reads. Their pieces are evaluated on their own when
// needed, and each is resolved then.
const RESOLVED_PIECE_BY_PIECE = /\b(?:LET|LAMBDA|IF|IFS|IFERROR|IFNA|CHOOSE|SWITCH)\s*\(/i;

/** Index of the `)` closing the bracket that opens at `open` in literal-blanked text, or -1. */
function closingBracket(blanked: string, open: number): number {
  const depth = { value: 0 };
  const close = Array.from(blanked.slice(open)).findIndex((char) => {
    if (char === "(") depth.value += 1;
    if (char === ")") depth.value -= 1;
    return depth.value === 0;
  });
  return close === -1 ? -1 : open + close;
}

/** An argument's value, a failure read as the error it is: an IF branch not taken must not stop the formula. */
function valueOf(arg: string, context: EvaluatorContext): CellValue {
  try {
    return context.evaluateFormula(arg);
  } catch (failure) {
    if (isFormulaError(failure)) return spreadsheetError(failure.display);
    throw failure;
  }
}

/** An argument read as a number, or the error it is; one left out or written empty is `fallback`. */
function numberAt(args: string[], index: number, context: EvaluatorContext, fallback?: number): number | SpreadsheetError | undefined {
  const arg = args[index];
  if (arg === undefined || arg.trim() === "") return fallback;
  return numberOrError(valueOf(arg, context));
}

/** OFFSET(reference, rows, cols, [height], [width]) as the reference it names, or its error. */
function offsetReference(args: string[], context: EvaluatorContext): string | SpreadsheetError {
  const reference = stripOuterParens(args[0] ?? "");
  const base = isSoleReference(reference) ? referenceBounds(reference) : null;
  if (!base || args.length < 3 || args.length > 5) return VALUE_ERROR;
  const [rows, cols, height, width] = [numberAt(args, 1, context, 0), numberAt(args, 2, context, 0), numberAt(args, 3, context), numberAt(args, 4, context)];
  const error = [rows, cols, height, width].find(isSpreadsheetErrorValue);
  if (error) return error;
  const number = (value: number | SpreadsheetError | undefined): number | undefined => (typeof value === "number" ? value : undefined);
  const moved = offsetBounds(base, { rows: number(rows) ?? 0, cols: number(cols) ?? 0, height: number(height), width: number(width) });
  return moved ? referenceText(moved) : REF_ERROR;
}

/** INDIRECT(ref_text, [a1]) as the reference it names, or its error. */
function indirectReference(args: string[], context: EvaluatorContext): string | SpreadsheetError {
  if (args.length < 1 || args.length > 2) return VALUE_ERROR;
  const text = valueOf(args[0] ?? "", context);
  if (isSpreadsheetErrorValue(text)) return text;
  const isA1 = args[1] === undefined || args[1].trim() === "" ? true : logicalOf(valueOf(args[1], context));
  if (isSpreadsheetErrorValue(isA1)) return isA1;
  if (typeof text !== "string") return REF_ERROR;
  const whole = indirectWholeText(text, isA1, context.currentCell);
  if (whole !== undefined) return whole === null ? REF_ERROR : (context.boundWholeReferences?.(whole) ?? whole);
  const bounds = indirectBounds(text, isA1, context.currentCell);
  if (bounds) return referenceText(bounds);
  return isA1 && text === text.trim() && isSoleReference(text) ? text : REF_ERROR;
}

/** The text a reference call is replaced by: its reference, or its error written out. */
export function resolvedCall(name: string, argumentText: string, context: EvaluatorContext): string {
  const args = argumentText.trim() === "" ? [] : parseFunctionArgs(argumentText);
  const reference = name.toUpperCase() === "OFFSET" ? offsetReference(args, context) : indirectReference(args, context);
  return typeof reference === "string" ? reference : reference.code;
}

/** `formula` with every OFFSET and INDIRECT call replaced by the reference it names, innermost first
 *  (the last to start holds no other). Text in string literals is left alone. */
export function resolveReferenceCalls(formula: string, context: EvaluatorContext): string {
  if (!NAMES_A_REFERENCE_CALL.test(formula) || RESOLVED_PIECE_BY_PIECE.test(blankedLiterals(formula))) return formula;
  const starts = [...blankedLiterals(formula).matchAll(REFERENCE_CALL)];
  return starts.reduceRight((text, match) => {
    const open = (match.index ?? 0) + match[0].length - 1;
    const close = closingBracket(blankedLiterals(text), open);
    if (close === -1) return text;
    const replacement = resolvedCall(match[1] ?? "", text.slice(open + 1, close), context);
    return text.slice(0, match.index) + replacement + text.slice(close + 1);
  }, formula);
}
