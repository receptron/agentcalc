/**
 * A call passing a reference through that ends a range (`SUM(A1:CHOOSE(2,A3,A4))`, `IF(c,A1,B1):A5`, and
 * `A1:IFERROR(B2,1)` in the forms passedReference.ts permits) answers a reference there, as in Excel: the call is
 * replaced by the cell it passes before the formula is read, as an INDEX call there is. One inside a choosing,
 * LET or LAMBDA call is left as written, so a branch never taken is never decided; that piece is read this way
 * when it is evaluated on its own. A catcher whose range is a first argument always read (decidingRangeEnd.ts), in a
 * cell formula as written that passes `passesDecidingErrorsAround`, is the exception, so the choosing call around it
 * reads the range. Calls are replaced last first, after any drawing catcher that may be read ahead
 * before the drawn choices written after it (`readsBeforeLaterChoices`), so its draw keeps its written turn.
 */

import { stripOuterParens } from "./outerParens";
import { standsUnread } from "./answersAlike";
import { isFormulaError } from "./formulaError";
import { blankedLiterals } from "./percentOperator";
import {
  answersAlikeAhead,
  closingBracket,
  holdsHeldReferenceCall,
  indexCallReference,
  joinedAtRangeOperator,
  ownFormula,
  readsReferenceCallsAhead,
  referenceCallAnswer,
} from "./referenceCalls";
import { besideRangeOperator } from "./rangeOperandValues";
import { withSheetNamedOnceInEvaluatorForm } from "./evaluatorFormReading";
import { isSoleReference } from "./spillCandidate";
import { isSpreadsheetError, spreadsheetError } from "./spreadsheet-errors";
import type { FormulaValue } from "./types";
import { isCellArray } from "./cellArray";
import { isWrittenValue } from "./writtenValue";
import { takesOwnCount, wholeCall } from "./heldDecisions";
import { mentionsMissingSheet } from "./sheetMentions";
import { callsTakeTheirCounts, endsBesideOneCell, endsInReaderArgument, isPlainDecision } from "./plainDecision";
import { functionRegistry, isPublicBuiltIn } from "./registry";
import { takesArgumentCount as takesCount } from "./functionArity";
import type { Evaluate } from "./unionCalls";
import { endErrorCode, passedThrough, type PassingReader, passesDirectly } from "./passedReference";
import { holdsBracketedRangeOperand } from "./groupedRangeEnd";
import { isPermittedDecidedLet, passesDecidingErrorsAround, passesErrorsAround } from "./errorPassingPermit";
import { boundReferenceOf, calledReferenceOf, passingReader } from "./answeredReferences";
import { reachesOwnCell } from "./ownCellReach";
import { namesMissingSheet } from "./rangeArguments";
import { isLiteralMemberCall } from "./unionSliceMembers";
import { writesOwnCellSlice, type SliceReading } from "./ownCellSlice";
import type { EvaluatorContext } from "./evaluatorContext";
import { matchesStartingNames } from "./nameCharacters";
import { computesAnOffsetBase, heldBackPositions, insidePieceByPieceCall } from "./pieceByPieceCalls";
import { laterRangeChoices } from "./laterRangeChoices";
import { choosesDrawnCell } from "./drawnCellChoice";
import { mayWriteLetBeside } from "./writtenLetEnd";
import {
  boxHolds,
  boxReference,
  boxSize,
  catcherOpening,
  heldAround,
  isCatcherChainFormula,
  keptStart,
  laterCatchers,
  rightCatcher,
} from "./catcherRangePartner";
import type { CellArea } from "./cellArea";
import { answersValueByGrammar } from "./valueGrammar";
import { rangeOrCellArea } from "./formulaRefs";
import { withEndIntersectionsWritten } from "./endIntersections";
import { indexToColumn } from "./parser";
import { withUppercaseReferences } from "./referenceCase";
import { endsInDecidingArgument } from "./decidingRangeEnd";

const CHOOSING_CALL = /(?<![\w.$])(?:IF|IFS|CHOOSE|SWITCH|IFERROR|IFNA|LET)\s*\(/gi;
// A cell written where the choosing call stood, to read the formula around it.
const PLACE_HELD = "A1";
// The bracket touches the name: `IFERROR (` is no call, so it is never read ahead (heldDecisions.ts).
const CATCHER_CALL = /(?<![\w.$])(?:IFERROR|IFNA)\(/gi;
const CATCHER_OPENING = /^(?:IFERROR|IFNA)\($/i;
const NAMES_A_CHOOSING_CALL = /\b(?:IF|IFS|CHOOSE|SWITCH|IFERROR|IFNA|LET)\s*\(/i;

/** A choosing call by position: where its name starts, its name and bracket as written, and whether it ends a range
 *  in a formula catcherRangePartner.ts permits. */
interface CallAt {
  start: number;
  opening: string;
  inChain: boolean;
  /** Whether a catcher is read ahead before the range-ending choosing calls written after it (`readsBeforeLaterChoices`). */
  beforeLater?: boolean;
  /** The cell's own formula as written, where the call stands in it unmoved; elsewhere no pick is read ahead. */
  written?: string;
}

/** One choosing call replaced by its cell: the text before and after, where the call closed, and whether the next
 *  catcher of a permitted chain is read ahead next. */
interface Rewrite {
  before: string;
  joined: string;
  close: number;
  readsOn: boolean;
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

/** What may be read ahead of a choosing call: an OFFSET or INDIRECT it chooses (`calls`), and a catcher's first
 *  argument that may answer anew (`anew`, passedReference.ts). */
interface ReadAhead {
  calls: boolean;
  anew: boolean;
  value: boolean;
  /** Whether a drawing pick may be decided ahead (`decidesPickAhead`). */
  picks: boolean;
  /** Whether a LET's names may be written in place: only where the call ends a range beside one cell in the cell's own
   *  formula, nothing glued to it (no intersection, union or chain), with only plain readers around it (writtenLetEnd.ts). */
  lets: boolean;
  /** Whether a reference holding an error may be passed (errorPassingPermit.ts). */
  errors: boolean;
  /** `errors`, and a LET deciding a call may pass its decided cell holding an error (errorPassingPermit.ts). */
  decidedErrors: boolean;
  /** `errors`, and the range is a whole argument of a plain reader (`endsInReaderArgument`), so passing changes no spill. */
  readerErrors: boolean;
}

/** The one cell the call `text` chooses, written or as an INDEX, OFFSET or INDIRECT call names it, or the error code
 *  that INDEX, a catcher or a drawn decision's value answers; null when it chooses no single cell. What is read ahead is
 *  as `ahead` permits. */
function chosenCell(text: string, evaluate: Evaluate, context: EvaluatorContext, ahead: ReadAhead, around: string | null): string | null {
  const reader = passingReader(context, ahead, holdsWrittenValues(context));
  const answer = passedThrough(text, reader, evaluate);
  const chosen = answer === null ? "" : stripOuterParens(answer).trim();
  const called = ahead.calls ? calledReferenceAhead(chosen, context) : null;
  const cell = indexCallReference(chosen, context, "area") ?? called ?? sliceReference(chosen, context) ?? chosen;
  if (isSpreadsheetError(cell) || isSoleReference(cell) || writesOwnCellSlice(text, cell, sliceReading(context))) return cell;
  const settled =
    around !== null && reader.answersAlike(around) && callsTakeTheirCounts(around, takesArgumentCount) && !mentionsMissingSheet(text, context.sheetNames);
  return settled ? decidedValueEnd(text, chosen, reader) : null;
}

/** Whether the plain reference `reference`, naming no sheet, covers a box `holdsOnlyValues` admits. */
export const holdsWrittenValues =
  (context: EvaluatorContext) =>
  (reference: string): boolean => {
    const box = reference.includes("!") ? null : rangeOrCellArea(reference);
    return box !== null && holdsOnlyValues(context)(box);
  };

/** The reference a TAKE or DROP of a written reference at literal positions answers (`TAKE(A1:A2,1)` → `A1`), as a
 *  union member or a range end written so reads it; null for any other text, and for one on a missing sheet. */
function sliceReference(chosen: string, context: EvaluatorContext): string | null {
  const ownCell = { cell: context.currentCell, sheet: context.currentSheet };
  if (!isLiteralMemberCall(chosen, (reference) => reachesOwnCell(reference, ownCell))) return null;
  const reference = boundReferenceOf(context)(chosen);
  return reference === null || namesMissingSheet(reference, context.sheetNames) ? null : reference;
}

/** Whether `name` takes `count` arguments, as registered and as IFS takes them in pairs. */
const takesCountAsWritten = (name: string, count: number): boolean => takesArgumentCount(name, count) && takesOwnCount(name, count);

/** How `writesOwnCellSlice` tells the formula's own cell and the counts a function takes. */
const sliceReading = (context: EvaluatorContext): SliceReading => ({
  reachesOwnCell: (reference) => reachesOwnCell(reference, { cell: context.currentCell, sheet: context.currentSheet }),
  takesArguments: takesCountAsWritten,
});

/** For a plain decision (`isPlainDecision`) already decided, whose chosen argument is one value: the error the range
 *  end then answers, so the decision is never drawn again; else null. Reached only where the range's other end is one
 *  cell, the text read around the call draws nothing and miscounts no call, and the call names no missing sheet. */
function decidedValueEnd(call: string, chosen: string, reader: PassingReader): string | null {
  if (chosen === "" || !decidesByFirstDrawAlone(call, reader)) return null;
  if (!isWrittenValue(chosen)) return null;
  const value = reader.evaluateKeepingTables(chosen);
  return isCellArray(value) ? null : endErrorCode(value);
}

/** Whether `call` is a plain decision (plainDecision.ts), every call in it given a count it takes, whose first argument
 *  draws. */
function decidesByFirstDrawAlone(call: string, reader: PassingReader): boolean {
  const parts = wholeCall(call);
  if (parts === null || !isPlainDecision(parts, call)) return false;
  if (reader.answersAlike(parts.args[0] ?? "")) return false;
  return callsTakeTheirCounts(call, takesArgumentCount);
}

/** `name`'s arguments counted as it takes them. */
function takesArgumentCount(name: string, count: number): boolean {
  const definition = functionRegistry.get(name);
  return definition !== undefined && takesCount(definition, count);
}

/** The reference a whole OFFSET or INDIRECT call chosen names; null where it names none, an error included, which the
 *  call's own evaluation then answers as it reads its arguments. */
function calledReferenceAhead(chosen: string, context: EvaluatorContext): string | null {
  const called = referenceCallAnswer(chosen, context, calledReferenceOf(context));
  return called !== null && isSoleReference(called) ? called : null;
}

/** Whether the choosing call from `start` to `close` may be read ahead: it stands in no argument read only when needed,
 *  no other reference call is held back, and the formula's other reference calls may be read ahead once it is gone,
 *  as the choosing call that kept them in their turn then is. In a formula catcherRangePartner.ts permits (`inChain`),
 *  the catchers after it in its chain of ranges are gone too, each read ahead right after the one before it. */
function readsCallAhead(text: string, blanked: string, start: number, close: number, inChain: boolean, deciding: boolean): boolean {
  if ((!deciding && heldBackPositions(blanked)[start] === true) || holdsHeldReferenceCall(blanked, start, close)) return false;
  const later = inChain ? laterCatchers(blanked, close) : [];
  return readsReferenceCallsAhead(heldAround(text, { start, close }, later, PLACE_HELD));
}

/** Whether the catcher from `start` to `close`, drawing, may be read ahead before the choosing calls written after it
 *  that end a range, which the pass decides first: its first argument answers a value by its grammar, nothing before
 *  it draws, every such call that draws always answers one of its written cells (drawnCellChoice.ts), at least one of
 *  them, it stands in no argument read only when needed, no reference call is held back and no OFFSET base is
 *  computed. Every draw after it is then taken after it. */
function readsBeforeLaterChoices(text: string, blanked: string, start: number, close: number): boolean {
  if (!drawsAValue(text.slice(start, close + 1)) || !answersAlikeAhead(text.slice(0, start))) return false;
  if (heldBackPositions(blanked)[start] === true || holdsHeldReferenceCall(blanked, start, close)) return false;
  if (computesAnOffsetBase(blankedLiterals(heldAround(text, { start, close }, [], PLACE_HELD)))) return false;
  const later = laterRangeChoices(blanked, close)?.map((span) => text.slice(span.start, span.close + 1));
  const drawing = later?.filter((call) => !answersAlikeAhead(call)) ?? [];
  return drawing.length > 0 && drawing.every(choosesDrawnCell);
}

/** Whether the catcher `call` of two arguments draws and its first answers a value, never a reference, by its grammar:
 *  read ahead as a value, a reference it chose would be lost. */
function drawsAValue(call: string): boolean {
  const args = wholeCall(call)?.args ?? [];
  return args.length === 2 && !answersAlikeAhead(call) && answersValueByGrammar(args[0] ?? "", isPublicBuiltIn);
}

/** How far the choosing call from `start` to `close` (its name and bracket `opening`) is read ahead: an OFFSET or
 *  INDIRECT it chooses where the call may be read ahead and draws nothing, and an argument answering anew where it may
 *  be read ahead and its bracket touches its name (`IFERROR (` is no call; heldDecisions.ts). */
function readAhead(
  text: string,
  blanked: string,
  at: CallAt,
  close: number,
  deciding: boolean,
): Omit<ReadAhead, "lets" | "errors" | "decidedErrors" | "readerErrors"> {
  const { start, opening, inChain } = at;
  const permitted =
    at.beforeLater === true ? readsBeforeLaterChoices(text, blanked, start, close) : readsCallAhead(text, blanked, start, close, inChain, deciding);
  const anew = permitted && !/\s\($/.test(opening);
  const value = anew && !standsUnread(blanked, start);
  return { calls: permitted && answersAlikeAhead(text.slice(start, close + 1)), anew, value, picks: value && decidesPickAhead(at) };
}

/** Whether the call at `at` may have a drawing pick decided ahead: in the cell's own formula as written it ends a
 *  range beside one cell with nothing glued to it (`endsBesideOneCell`), and nothing else written there draws. The
 *  calls after it are already replaced by their cells, their draws taken, and a piece is read after draws outside it,
 *  so only the whole formula as written tells whether deciding it now keeps every draw in its written turn. */
function decidesPickAhead({ written, start, opening }: CallAt): boolean {
  const close = written === undefined ? -1 : closingBracket(blankedLiterals(written), start + opening.length - 1);
  if (written === undefined || close === -1 || !endsBesideOneCell(written, start, close + 1)) return false;
  return answersAlikeAhead(`${written.slice(0, start)}${PLACE_HELD}${written.slice(close + 1)}`);
}

/** Whether `formula` is the cell's whole formula as written, not a piece of it read on its own: a reference call or a
 *  catcher reads its argument so, and a reference call may read it again. */
export const isCellFormula = (formula: string, context: EvaluatorContext): boolean =>
  context.rootFormula !== undefined && context.rootFormula.replace(/^=/, "").trim() === formula.replace(/^=/, "").trim();

/** Whether `formula` is the cell's own formula as the user wrote it, `own`, no rewrite applied but its
 *  references upper-cased, which changes no reading. */
const writtenUnchanged = (formula: string, own: string): boolean => withUppercaseReferences(own.replace(/^=/, "").trim()) === formula.replace(/^=/, "").trim();

/** `text` with the choosing call starting at `start` replaced by its cell, when it ends a range and sits in no call
 *  read piece by piece; an IFERROR, IFNA or LET only when `isBracketed` says the formula held no bracketed range operand.
 *  `cellFormula` is the cell's own formula as written, or null for a piece of it; the text around the call is read
 *  from it, so a later call already replaced hides no draw. */
function rewrittenAt(text: string, at: CallAt, isBracketed: () => boolean, context: EvaluatorContext, cellFormula: string | null): Rewrite | null {
  const { start, opening } = at;
  const blanked = blankedLiterals(text);
  const close = closingBracket(blanked, start + opening.length - 1);
  if (close === -1 || !besideRangeOperator(text, start, close + 1)) return null;
  const deciding = decidingAround(text, at, close + 1, cellFormula, context);
  if (deciding === null && insidePieceByPieceCall(blanked, start)) return null;
  const call = text.slice(start, close + 1);
  if (passesDirectly(call) && isBracketed()) return null;
  // Calls are replaced last first, so the text before this one is the cell formula's own and the text after it is not.
  const around = deciding ?? (cellFormula !== null && endsBesideOneCell(cellFormula, start, close + 1) ? heldAt(cellFormula, start, close + 1) : null);
  const ahead = {
    ...readAhead(text, blanked, at, close, deciding !== null),
    ...cellPermits(around, cellFormula?.slice(start, close + 1) ?? "", cellFormula, context),
  };
  // A spill an outer choice or the whole formula would newly answer is one an earlier cell may already have read past.
  const readerErrors = ahead.errors && deciding === null && cellFormula !== null && endsInReaderArgument(cellFormula, start, close + 1);
  const cell = chosenCell(call, caughtEvaluate(context), context, { ...ahead, readerErrors }, around);
  if (cell === null) return null;
  const joined = joinedAtRangeOperator(text.slice(0, start), cell, text.slice(close + 1), context.currentSheet);
  return { before: text, joined, close, readsOn: at.inChain && isSoleReference(cell) };
}

/** `formula` with the text from `start` to `end` (exclusive) written as one cell, its leading `=` dropped. */
const heldAt = (formula: string, start: number, end: number): string => `${formula.slice(0, start)}${PLACE_HELD}${formula.slice(end)}`.replace(/^=/, "");

/** For a catcher ending at `end` whose range is always read by the choosing calls around it (decidingRangeEnd.ts), in
 *  the cell's own formula as written, unchanged so far and in no call refused for its argument count: that formula with
 *  the catcher written as one cell, where `passesDecidingErrorsAround` holds (errorPassingPermit.ts); else null, and the
 *  catcher, inside a choosing call, is left as on main. */
function decidingAround(text: string, at: CallAt, end: number, cellFormula: string | null, context: EvaluatorContext): string | null {
  // The evaluator's text may already be rewritten (spaces closed, a slice written in), so the cell's own text decides.
  const written = ownFormula(context);
  if (cellFormula !== text || written.replace(/^=/, "") !== text.replace(/^=/, "") || !CATCHER_OPENING.test(at.opening)) return null;
  // A choosing call refused for its argument count reads no argument, so nothing in it may be read ahead.
  if (!endsInDecidingArgument(text, at.start, end, takesCountAsWritten)) return null;
  const around = heldAt(text, at.start, end);
  return passesDecidingErrorsAround(around, written) ? around : null;
}

/** What the cell's own formula as written, `cellFormula` (null for a piece of it), permits the call `call` it writes,
 *  `around` that formula with the call written as one cell (null where it ends no range beside one cell). */
function cellPermits(
  around: string | null,
  call: string,
  cellFormula: string | null,
  context: EvaluatorContext,
): Pick<ReadAhead, "lets" | "errors" | "decidedErrors"> {
  const lets = around !== null && cellFormula !== null && mayWriteLetBeside(cellFormula, around, (name) => functionRegistry.hasFunction(name));
  const own = ownFormula(context);
  const errors = passesErrorsAround(around, own);
  // The evaluator may have rewritten the formula (`@B3` to `B3`) before it is read here, so the LET is only taken as written where no rewrite did.
  const decidedErrors = errors && cellFormula !== null && writtenUnchanged(cellFormula, own) && isPermittedDecidedLet(call, takesCountAsWritten);
  return { lets, errors, decidedErrors };
}

/** `text` with the choosing call at `at` replaced by its cell, and in a permitted chain each next catcher read ahead in
 *  turn; `text` where the call is kept. */
function resolvedAt(text: string, at: CallAt, isBracketed: () => boolean, context: EvaluatorContext, cellFormula: string | null): string {
  const first = rewrittenAt(text, at, isBracketed, context, cellFormula);
  return first === null ? text : followedChain(first, isBracketed, context);
}

/** `first`'s rewritten text with each next catcher of its permitted chain read ahead in turn, until one is kept. */
function followedChain(first: Rewrite, isBracketed: () => boolean, context: EvaluatorContext): string {
  let step = first;
  while (step.readsOn) {
    const next = nextCatcherAt(step);
    const following = next === null ? null : rewrittenAt(step.joined, next, isBracketed, context, null);
    if (following === null) return step.joined;
    step = following;
  }
  return step.joined;
}

/** Where the catcher after the one `step` replaced by its cell starts in its rewritten text, read as a piece of the
 *  cell's formula; null where there is none or the rewrite moved it. */
function nextCatcherAt(step: Rewrite): CallAt | null {
  const later = rightCatcher(blankedLiterals(step.before), step.close);
  const start = later === null ? null : keptStart(step.before, step.joined, later.start);
  const opening = start === null ? null : catcherOpening(step.joined.slice(start));
  return start === null || opening === null ? null : { start, opening, inChain: true };
}

// Past this many cells a chain's box is not checked, and its catchers read as before.
const MOST_BOX_CELLS = 1024;

/** Whether `box` is small, away from the formula's own cell, and written only as values or blanks no table could spill
 *  into, told without calculating anything: a formula there could read the formula's own cell, which a catcher
 *  reaching it would then read in a loop. */
export const holdsOnlyValues =
  (context: Pick<EvaluatorContext, "currentCell" | "writtenValuesOnly">) =>
  (box: CellArea): boolean => {
    const { currentCell, writtenValuesOnly } = context;
    if (currentCell === undefined || writtenValuesOnly === undefined || boxHolds(box, currentCell)) return false;
    return boxSize(box) <= MOST_BOX_CELLS && writtenValuesOnly(boxReference(box));
  };

/** `formula` with each drawing catcher that ends a range, in written order, replaced by its cell where it may be read
 *  ahead before the range-ending choosing calls written after it (`readsBeforeLaterChoices`), so it draws first. */
function catchersBeforeLaterChoices(formula: string, isBracketed: () => boolean, context: EvaluatorContext): string {
  let text = formula;
  let at = catcherFrom(text, 0);
  while (at !== null) {
    const step = readsBefore(text, at, context) ? rewrittenAt(text, at, isBracketed, context, null) : null;
    text = step?.joined ?? text;
    at = catcherFrom(text, at.start + 1);
  }
  return text;
}

/** Whether the catcher at `at` of `text` passes `readsBeforeLaterChoices` and falls back on a reference holding only
 *  written values away from the formula's cell, so nothing else replaces it here: reading any other fallback ahead may
 *  read the formula's own cell. */
function readsBefore(text: string, at: CallAt, context: EvaluatorContext): boolean {
  const blanked = blankedLiterals(text);
  const close = closingBracket(blanked, at.start + at.opening.length - 1);
  if (close === -1 || !readsBeforeLaterChoices(text, blanked, at.start, close)) return false;
  const fallback = wholeCall(text.slice(at.start, close + 1))?.args[1] ?? "";
  return holdsWrittenValues(context)(fallback.trim());
}

/** The first catcher, its bracket touching its name, starting at or after `from` of `text`; null for none. */
function catcherFrom(text: string, from: number): CallAt | null {
  const match = matchesStartingNames(blankedLiterals(text), CATCHER_CALL).find(({ index = 0 }) => index >= from);
  return match === undefined ? null : { start: match.index ?? 0, opening: match[0], inChain: false, beforeLater: true };
}

/** `formula` with each choosing call that ends a range replaced by the cell it chooses, last first, after any drawing
 *  catcher read ahead before the choosing calls written after it (`catchersBeforeLaterChoices`). */
export function resolveChoiceRanges(formula: string, context: EvaluatorContext): string {
  if (!NAMES_A_CHOOSING_CALL.test(formula) || !formula.includes(":")) return formula;
  const known: { bracketed?: boolean } = {};
  // Read from the formula as received: a rewrite on another sheet writes brackets of its own.
  const isBracketed = (): boolean => (known.bracketed ??= holdsBracketedRangeOperand(formula));
  const asWritten = isCellFormula(formula, context) ? formula : null;
  const inChain = asWritten !== null && isCatcherChainFormula(asWritten, (text) => answersValueByGrammar(text, isPublicBuiltIn), holdsOnlyValues(context));
  const ahead = inChain ? formula : catchersBeforeLaterChoices(formula, isBracketed, context);
  // The text around a call is read from the cell's formula by position, which a catcher read ahead has moved.
  const cellFormula = ahead === formula ? asWritten : null;
  const resolved = matchesStartingNames(blankedLiterals(ahead), CHOOSING_CALL).reduceRight(
    (text, match) =>
      resolvedAt(text, { start: match.index ?? 0, opening: match[0], inChain, written: cellFormula ?? undefined }, isBracketed, context, cellFormula),
    ahead,
  );
  if (resolved === formula) return formula;
  return withEndIntersectionsWritten(withSheetNamedOnceInEvaluatorForm(resolved), writtenCellFormula(context), context.currentSheet, (name) =>
    functionRegistry.hasFunction(name),
  );
}

/** The cell's formula as written in the sheet, read only while a cell's own formula is evaluated: the text handed to the
 *  evaluator has its whole columns and rows already bounded to the data, which an intersection must not see. */
function writtenCellFormula(context: EvaluatorContext): string | undefined {
  const { rootFormula, currentCell, cellFormula } = context;
  if (rootFormula === undefined || currentCell === undefined) return undefined;
  return cellFormula?.(`${indexToColumn(currentCell.col)}${currentCell.row + 1}`) ?? undefined;
}
