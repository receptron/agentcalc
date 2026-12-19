/**
 * A call passing a reference through that ends a range (`SUM(A1:CHOOSE(2,A3,A4))`, `IF(c,A1,B1):A5`, and
 * `A1:IFERROR(B2,1)` in the forms passedReference.ts permits) answers a reference there, as in Excel: the call is
 * replaced by the cell it passes before the formula is read, as an INDEX call there is. One inside a choosing,
 * LET or LAMBDA call is left as written, so a branch never taken is never decided; that piece is read this way
 * when it is evaluated on its own.
 */

import { stripOuterParens } from "./outerParens";
import { isFormulaError } from "./formulaError";
import { blankedLiterals } from "./percentOperator";
import { closingBracket, indexCallReference, joinedAtRangeOperator } from "./referenceCalls";
import { besideRangeOperator } from "./rangeOperandValues";
import { withSheetNamedOnceInEvaluatorForm } from "./evaluatorFormReading";
import { isSoleReference } from "./spillCandidate";
import { isSpreadsheetError, spreadsheetError } from "./spreadsheet-errors";
import type { FormulaValue } from "./types";
import type { Evaluate } from "./unionCalls";
import { passedThrough, passesDirectly } from "./passedReference";
import { holdsBracketedRangeOperand } from "./groupedRangeEnd";
import { passingReader } from "./answeredReferences";
import type { EvaluatorContext } from "./evaluatorContext";
import { matchesStartingNames } from "./nameCharacters";
import { codeUnits } from "./codeUnits";

const CHOOSING_CALL = /(?<![\w.$])(?:IF|IFS|CHOOSE|SWITCH|IFERROR|IFNA|LET)\s*\(/gi;
const NAMES_A_CHOOSING_CALL = /\b(?:IF|IFS|CHOOSE|SWITCH|IFERROR|IFNA|LET)\s*\(/i;
const READ_PIECE_BY_PIECE = new Set(["LET", "LAMBDA", "IF", "IFS", "IFERROR", "IFNA", "CHOOSE", "SWITCH"]);
const CALL_NAME_BEFORE = /([A-Za-z_][\w.]*)\s*$/;

/** The names of the calls whose brackets hold position `at` of literal-blanked text, outermost first. */
export function enclosingCalls(blanked: string, at: number): string[] {
  const open: string[] = [];
  codeUnits(blanked.slice(0, at)).forEach((char, index) => {
    if (char === "(") open.push((CALL_NAME_BEFORE.exec(blanked.slice(0, index))?.[1] ?? "").toUpperCase());
    else if (char === ")") open.pop();
  });
  return open;
}

/** `evaluate` as the choosing functions read a deciding argument, a failure as its error value. */
const caughtEvaluate =
  (context: EvaluatorContext): Evaluate =>
  (text: string): FormulaValue => {
    try {
      return (context.evaluateValue ?? context.evaluateFormula)(text);
    } catch (failure) {
      if (isFormulaError(failure)) return spreadsheetError(failure.display);
      throw failure;
    }
  };

/** The one cell the call `text` chooses, written or as an INDEX call picks it, or the error code that
 *  INDEX answers; null when it chooses no single cell. */
function chosenCell(text: string, evaluate: Evaluate, context: EvaluatorContext): string | null {
  const answer = passedThrough(text, passingReader(context), evaluate);
  const chosen = answer === null ? "" : stripOuterParens(answer).trim();
  const cell = indexCallReference(chosen, context, "area") ?? chosen;
  return isSpreadsheetError(cell) || isSoleReference(cell) ? cell : null;
}

/** `text` with the choosing call starting at `start` replaced by its cell, when it ends a range and sits in no call
 *  read piece by piece; an IFERROR, IFNA or LET only when `isBracketed` says the formula held no bracketed range operand. */
function resolvedAt(text: string, match: RegExpMatchArray, isBracketed: () => boolean, context: EvaluatorContext): string {
  const start = match.index ?? 0;
  const blanked = blankedLiterals(text);
  const close = closingBracket(blanked, start + match[0].length - 1);
  if (close === -1 || !besideRangeOperator(text, start, close + 1)) return text;
  if (enclosingCalls(blanked, start).some((name) => READ_PIECE_BY_PIECE.has(name))) return text;
  const call = text.slice(start, close + 1);
  if (passesDirectly(call) && isBracketed()) return text;
  const cell = chosenCell(call, caughtEvaluate(context), context);
  return cell === null ? text : joinedAtRangeOperator(text.slice(0, start), cell, text.slice(close + 1), context.currentSheet);
}

/** `formula` with each choosing call that ends a range replaced by the cell it chooses, last first. */
export function resolveChoiceRanges(formula: string, context: EvaluatorContext): string {
  if (!NAMES_A_CHOOSING_CALL.test(formula) || !formula.includes(":")) return formula;
  const starts = matchesStartingNames(blankedLiterals(formula), CHOOSING_CALL);
  const known: { bracketed?: boolean } = {};
  // Read from the formula as received: a rewrite on another sheet writes brackets of its own.
  const isBracketed = (): boolean => (known.bracketed ??= holdsBracketedRangeOperand(formula));
  const resolved = starts.reduceRight((text, match) => resolvedAt(text, match, isBracketed, context), formula);
  return resolved === formula ? formula : withSheetNamedOnceInEvaluatorForm(resolved);
}
