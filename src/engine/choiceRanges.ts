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
import { answersAlikeAhead, closingBracket, indexCallReference, joinedAtRangeOperator, readsReferenceCallsAhead, referenceCallAnswer } from "./referenceCalls";
import { besideRangeOperator } from "./rangeOperandValues";
import { withSheetNamedOnceInEvaluatorForm } from "./evaluatorFormReading";
import { isSoleReference } from "./spillCandidate";
import { isSpreadsheetError, spreadsheetError } from "./spreadsheet-errors";
import type { FormulaValue } from "./types";
import type { Evaluate } from "./unionCalls";
import { passedThrough, passesDirectly } from "./passedReference";
import { holdsBracketedRangeOperand } from "./groupedRangeEnd";
import { calledReferenceOf, passingReader } from "./answeredReferences";
import type { EvaluatorContext } from "./evaluatorContext";
import { matchesStartingNames } from "./nameCharacters";
import { insidePieceByPieceCall } from "./pieceByPieceCalls";

const CHOOSING_CALL = /(?<![\w.$])(?:IF|IFS|CHOOSE|SWITCH|IFERROR|IFNA|LET)\s*\(/gi;
const NAMES_A_CHOOSING_CALL = /\b(?:IF|IFS|CHOOSE|SWITCH|IFERROR|IFNA|LET)\s*\(/i;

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

/** The cell a choosing call chooses, and whether an OFFSET or INDIRECT call chosen was read ahead to name it. */
interface ChosenCell {
  readonly cell: string;
  readonly calledAhead: boolean;
}

/** The one cell the call `text` chooses, written or as an INDEX, OFFSET or INDIRECT call names it, or the error code
 *  that INDEX answers; null when it chooses no single cell. */
function chosenCell(text: string, evaluate: Evaluate, context: EvaluatorContext): ChosenCell | null {
  const answer = passedThrough(text, passingReader(context), evaluate);
  const chosen = answer === null ? "" : stripOuterParens(answer).trim();
  const indexed = indexCallReference(chosen, context, "area");
  const called = indexed === null ? calledReferenceAhead(chosen, context) : null;
  const cell = indexed ?? called ?? chosen;
  return isSpreadsheetError(cell) || isSoleReference(cell) ? { cell, calledAhead: called !== null } : null;
}

/** The reference a whole OFFSET or INDIRECT call chosen names; null where it names none, an error included, which the
 *  call's own evaluation then answers as it reads its arguments. */
function calledReferenceAhead(chosen: string, context: EvaluatorContext): string | null {
  const called = referenceCallAnswer(chosen, context, calledReferenceOf(context));
  return called !== null && isSoleReference(called) ? called : null;
}

/** `text` with the choosing call starting at `start` replaced by its cell, when it ends a range and sits in no call
 *  read piece by piece; an IFERROR, IFNA or LET only when `isBracketed` says the formula held no bracketed range operand.
 *  A cell an OFFSET or INDIRECT call names only where the choosing call draws nothing and the formula's other reference
 *  calls may then be read ahead: the formula no longer names the choosing call that kept them in their turn. */
function resolvedAt(text: string, match: RegExpMatchArray, isBracketed: () => boolean, context: EvaluatorContext): string {
  const start = match.index ?? 0;
  const blanked = blankedLiterals(text);
  const close = closingBracket(blanked, start + match[0].length - 1);
  if (close === -1 || !besideRangeOperator(text, start, close + 1)) return text;
  if (insidePieceByPieceCall(blanked, start)) return text;
  const call = text.slice(start, close + 1);
  if (passesDirectly(call) && isBracketed()) return text;
  const chosen = chosenCell(call, caughtEvaluate(context), context);
  if (chosen === null) return text;
  const rewritten = joinedAtRangeOperator(text.slice(0, start), chosen.cell, text.slice(close + 1), context.currentSheet);
  if (!chosen.calledAhead) return rewritten;
  return readsReferenceCallsAhead(rewritten) && answersAlikeAhead(call) ? rewritten : text;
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
