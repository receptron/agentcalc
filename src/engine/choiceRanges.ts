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
import {
  answersAlikeAhead,
  closingBracket,
  holdsHeldReferenceCall,
  indexCallReference,
  joinedAtRangeOperator,
  namesReferenceCall,
  readsReferenceCallsAhead,
  referenceCallAnswer,
} from "./referenceCalls";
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
import { heldBackPositions, insidePieceByPieceCall } from "./pieceByPieceCalls";
import { rangeEndUnread, type ReadsArguments } from "./unreadRangeEnd";

const CHOOSING_CALL = /(?<![\w.$])(?:IF|IFS|CHOOSE|SWITCH|IFERROR|IFNA|LET)\s*\(/gi;
// A cell written where the choosing call stood, to read the formula around it.
const PLACE_HELD = "A1";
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

/** What may be read ahead of a choosing call: an OFFSET or INDIRECT it chooses (`calls`), and a catcher's first
 *  argument that may answer anew (`anew`, passedReference.ts). */
interface ReadAhead {
  calls: boolean;
  anew: boolean;
}

/** The one cell the call `text` chooses, written or as an INDEX, OFFSET or INDIRECT call names it, or the error code
 *  that INDEX or a catcher answers; null when it chooses no single cell. What is read ahead is as `ahead` permits. */
function chosenCell(text: string, evaluate: Evaluate, context: EvaluatorContext, ahead: ReadAhead): string | null {
  const answer = passedThrough(text, passingReader(context, ahead.anew), evaluate);
  const chosen = answer === null ? "" : stripOuterParens(answer).trim();
  const called = ahead.calls ? calledReferenceAhead(chosen, context) : null;
  const cell = indexCallReference(chosen, context, "area") ?? called ?? chosen;
  return isSpreadsheetError(cell) || isSoleReference(cell) ? cell : null;
}

/** The reference a whole OFFSET or INDIRECT call chosen names; null where it names none, an error included, which the
 *  call's own evaluation then answers as it reads its arguments. */
function calledReferenceAhead(chosen: string, context: EvaluatorContext): string | null {
  const called = referenceCallAnswer(chosen, context, calledReferenceOf(context));
  return called !== null && isSoleReference(called) ? called : null;
}

/** Whether the choosing call from `start` to `close` may be read ahead: it stands in no argument read only when needed,
 *  no other reference call is held back, and the formula's other reference calls may be read ahead once it is gone,
 *  as the choosing call that kept them in their turn then is. */
function readsCallAhead(text: string, blanked: string, start: number, close: number): boolean {
  if (heldBackPositions(blanked)[start] === true || holdsHeldReferenceCall(blanked, start, close)) return false;
  return readsReferenceCallsAhead(`${text.slice(0, start)}${PLACE_HELD}${text.slice(close + 1)}`);
}

/** How far the choosing call from `start` to `close` (its name and bracket `opening`) is read ahead: an OFFSET or
 *  INDIRECT it chooses where the call may be read ahead and draws nothing, and an argument answering anew where it may
 *  be read ahead and its bracket touches its name (`IFERROR (` is no call; heldDecisions.ts). */
function readAhead(text: string, blanked: string, start: number, close: number, opening: string): ReadAhead {
  const permitted = readsCallAhead(text, blanked, start, close);
  return { calls: permitted && answersAlikeAhead(text.slice(start, close + 1)), anew: permitted && !/\s\($/.test(opening) };
}

/** `text` with the choosing call starting at `start` replaced by its cell, when it ends a range and sits in no call
 *  read piece by piece; an IFERROR, IFNA or LET only when `isBracketed` says the formula held no bracketed range operand. */
function resolvedAt(text: string, match: RegExpMatchArray, gates: ResolvingGates, context: EvaluatorContext): string {
  const start = match.index ?? 0;
  const blanked = blankedLiterals(text);
  const close = closingBracket(blanked, start + match[0].length - 1);
  if (close === -1 || !besideRangeOperator(text, start, close + 1)) return text;
  if (insidePieceByPieceCall(blanked, start) || (gates.mayLeaveUnread && rangeEndUnread(text, start, gates.readsArguments))) return text;
  const call = text.slice(start, close + 1);
  if (passesDirectly(call) && gates.isBracketed()) return text;
  const cell = chosenCell(call, caughtEvaluate(context), context, readAhead(text, blanked, start, close, match[0]));
  return cell === null ? text : joinedAtRangeOperator(text.slice(0, start), cell, text.slice(close + 1), context.currentSheet);
}

/** What decides whether a choosing call beside `:` is read ahead, besides its place: whether the formula holds a
 *  bracketed range operand, which calls read their arguments (`rangeEndUnread`), and whether a choice at an unread end
 *  may be left written: not where the formula names a reference call, whose read-ahead a choice left in it vetoes. */
interface ResolvingGates {
  isBracketed: () => boolean;
  readsArguments: ReadsArguments;
  mayLeaveUnread: boolean;
}

/** `formula` with each choosing call that ends a range replaced by the cell it chooses, last first. */
export function resolveChoiceRanges(formula: string, context: EvaluatorContext, readsArguments: ReadsArguments): string {
  if (!NAMES_A_CHOOSING_CALL.test(formula) || !formula.includes(":")) return formula;
  const starts = matchesStartingNames(blankedLiterals(formula), CHOOSING_CALL);
  const known: { bracketed?: boolean } = {};
  // Read from the formula as received: a rewrite on another sheet writes brackets of its own.
  const isBracketed = (): boolean => (known.bracketed ??= holdsBracketedRangeOperand(formula));
  const mayLeaveUnread = !namesReferenceCall(formula);
  const resolved = starts.reduceRight((text, match) => resolvedAt(text, match, { isBracketed, readsArguments, mayLeaveUnread }, context), formula);
  return resolved === formula ? formula : withSheetNamedOnceInEvaluatorForm(resolved);
}
