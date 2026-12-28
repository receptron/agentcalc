/**
 * OFFSET, INDIRECT and TRIMRANGE answer a reference, so each call is replaced by the reference it names before
 * the formula is evaluated (`SUM(OFFSET(A1,1,0,2,1))` → `SUM(A2:A3)`), but for a call left for its own turn (an OFFSET
 * whose base draws, drawingOffsetBase.ts): every function then reads a
 * real reference, ROW and blanks included. The calculator evaluates on demand and keeps no
 * dependency graph, so a reference worked out here is read fresh, its circular reads guarded as any.
 */

import { ownFormulaRead } from "./ownFormulaRead";
import { parseFunctionArgs } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
import { indexToColumn } from "./parser";
import { quotedSheetName } from "./sheetNameQuoting";
import { stripOuterParens } from "./outerParens";
import { withDefinedNames } from "./definedNameExpansion";
import { isSoleRangeReference, isSoleReference } from "./spillCandidate";
import { functionRegistry, numberOrError } from "./registry";
import { snappedToWhole } from "./digitCount";
import { answersAnew, evaluatesAlike, standsUnread } from "./answersAlike";
import { logicalOf } from "./logicalValues";
import { isSpreadsheetErrorValue, REF_ERROR, spreadsheetError, VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";
import { isFormulaError } from "./formulaError";
import { unionPieces } from "./referenceAreas";
import { loneWrittenError } from "./errorLiterals";
import { spillReadFailure } from "./spillReadFailure";
import {
  enterReadAheadArgument,
  enterReadAheadArgumentOf,
  keepReadAhead,
  leaveReadAheadArgument,
  leaveReadAheadArgumentHanding,
  readAheadKey,
  readsArgument,
  readsInScope,
  takeReadAhead,
} from "./readAheadValues";
import { scalarOf } from "./cellArray";

import { INDEX_AREA_ARGUMENT, INDEX_MOST_ARGUMENTS, liftsOverPositions, positionsDrawOnce } from "./indexRangeEnds";
import type { CellValue, FormulaValue } from "./types";
import { indirectBounds, indirectWholeText, offsetBounds, referenceBounds, referenceText } from "./referenceArithmetic";
import { trimModeOf, trimmedBounds, type TrimMode } from "./trimRange";
import { positionOutsideError, resolveIndexSpan, tableShape, type RangeBounds } from "./formulaRefs";
import { indexPositions } from "./indexPositions";
import type { EvaluatorContext } from "./evaluatorContext";
import { withSheetNamedOnceAtEnds, withSheetNamedOnceInR1C1 } from "./sheetRangeEnds";
import { withSheetNamedOnceInEvaluatorForm } from "./evaluatorFormReading";
import { computedRangeError, errorAtRangeArgument, mayNameReference, namesMissingSheet, type RangeReading } from "./rangeArguments";
import { missingSheetBehindError } from "./missingSheetPrecedence";
import { reachesPastGrid } from "./offGridReferences";
import { matchesStartingNames } from "./nameCharacters";
import { answersNoReference } from "./drawnChoiceText";
import { isCellReferenceName, isLogicalName } from "./boundNames";
import { isCellReferenceArgument } from "./cellReferenceArgument";
import { besideRangeOperator } from "./rangeOperandValues";
import { joinedOnSheets } from "./rangeOperandBrackets";
import { offsetBase } from "./offsetBase";
import { isDrawingOffsetBase, isDrawingOffsetCall } from "./drawingOffsetBase";
import type { ReferenceOf } from "./referenceOf";
import { codeUnits } from "./codeUnits";
import { readKeeping } from "./computedRangeReads";
import { mayResolveComputedOffset } from "./computedOffsetRule";
import { computesAnOffsetBase, heldBackPositions, namesHandedAlone, namesPieceByPieceCall } from "./pieceByPieceCalls";

const REFERENCE_CALL = /(?<![\w.$])(OFFSET|INDIRECT|TRIMRANGE|ANCHORARRAY)\s*\(/gi;
const NAMES_A_REFERENCE_CALL = /\b(?:OFFSET|INDIRECT|TRIMRANGE|ANCHORARRAY)\s*\(/i;
const INDEX_CALL_NAMED = /\bINDEX\s*\(/i;

/** Index of the `)` closing the bracket that opens at `open` in literal-blanked text, or -1. */
export function closingBracket(blanked: string, open: number): number {
  const depth = { value: 0 };
  const close = codeUnits(blanked.slice(open)).findIndex((char) => {
    if (char === "(") depth.value += 1;
    if (char === ")") depth.value -= 1;
    return depth.value === 0;
  });
  return close === -1 ? -1 : open + close;
}

/** For each position of literal-blanked text, the index of the `)` closing a `(` there (as closingBracket finds it),
 *  else -1: one pass, so a formula of many calls is not rescanned once per call. */
export function closingBrackets(blanked: string): readonly number[] {
  const open: number[] = [];
  return codeUnits(blanked).reduce<number[]>((closes, char, at) => {
    closes.push(-1);
    if (char === "(") open.push(at);
    const opened = char === ")" ? open.pop() : undefined;
    if (opened !== undefined) closes[opened] = at;
    return closes;
  }, []);
}

/** The bracket closes of the text a pass reads, scanned again only once a call is replaced. */
function scannedText(): (text: string) => { readonly closes: readonly number[] } {
  const last = { text: "", closes: closingBrackets("") };
  return (text) => {
    if (text !== last.text) Object.assign(last, { text, closes: closingBrackets(blankedLiterals(text)) });
    return last;
  };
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
  return numberOrError(valueOf(arg, context), context);
}

const numberOnly = (value: number | SpreadsheetError | undefined): number | undefined => (typeof value === "number" ? value : undefined);

const OFFSET_ARGS = { min: 3, max: 5 };

const OFFSET_CALL = /(?<![\w.$])OFFSET\s*\(/gi;

// A written error ending in `!` names no sheet.
const WRITTEN_ERRORS_WITH_BANG = /#(?:NULL|DIV\/0|VALUE|REF|NUM|SPILL|CALC|ERROR)!/gi;

// No name standing alone but TRUE, FALSE or a cell (`REDUCE(1,{1},RANDBETWEEN)`, `MAP(…,LHS)`): what one runs is not told.
const handsNoName = (text: string): boolean => namesHandedAlone(blankedLiterals(text)).every((name) => isLogicalName(name) || isCellReferenceName(name));

/** Whether `base` writes no reference (`answersNoReference`, as `1/0` or `IF(TRUE,1/0,1)`), draws nothing and hands no
 *  name to a helper, so it answers alike each time it is read. */
function writesNoReferenceAlike(base: string): boolean {
  const isBuiltIn = (name: string): boolean => functionRegistry.isBuiltIn(name);
  return answersNoReference(base, isBuiltIn) && evaluatesAlike(base, isBuiltIn) && handsNoName(base);
}

/** Whether `text` holds an OFFSET call whose reference is a calculation that may name one (`OFFSET(IF(TRUE,A1),0,0)`):
 *  read ahead of its evaluation, such a call names no reference (#VALUE!), though evaluated it does. A base writing no
 *  reference alike (`writesNoReferenceAlike`) answers OFFSET's error either way, in a text that hands no name to a helper
 *  and names no sheet (no `!` outside its texts), whose missing sheet would answer first. */
export function holdsOffsetOfCalculation(text: string): boolean {
  const blanked = blankedLiterals(text);
  const settlesAlike = !blanked.replace(WRITTEN_ERRORS_WITH_BANG, "").includes("!") && handsNoName(text);
  return matchesStartingNames(blanked, OFFSET_CALL).some((match) => {
    const open = (match.index ?? 0) + match[0].length - 1;
    const close = closingBracket(blanked, open);
    const base = (parseFunctionArgs(text.slice(open + 1, close === -1 ? text.length : close))[0] ?? "").trim();
    return unionPieces(base) === null && loneWrittenError(base) === undefined && !(settlesAlike && writesNoReferenceAlike(base));
  });
}

/** How OFFSET's reference is read for the error it is. Read ahead, OFFSET follows only an INDEX call to
 *  its reference, so any other call that may name one (`IF(TRUE,C1)`) is left to OFFSET's own reading
 *  rather than evaluated to the value of the cell it names; a draw is not evaluated ahead either. */
const offsetReading = (context: EvaluatorContext, evaluate: RangeRead = (arg) => tableValueOf(arg, context), noted: NotedBase = {}): RangeReading => ({
  referenceOf: (arg) => notedBase(noted, arg, indexCallReference(arg, context, "area")),
  decidedAhead: (arg) =>
    writesNoReferenceAlike(arg) ||
    (evaluatesAlike(arg, (name) => functionRegistry.isBuiltIn(name)) && (!mayNameReference(arg) || indexCallReference(arg, context, "area") !== null)),
  evaluate,
  sheetNames: context.sheetNames,
});

/** The reference an INDEX call written as OFFSET's base named when it was read for its error, and that call. */
interface NotedBase {
  text?: string;
  reference?: string;
}

const notedBase = (noted: NotedBase, text: string, reference: string | null): string | null => {
  if (reference !== null) Object.assign(noted, { text, reference });
  return reference;
};

/** `referenceOf`, answering for the base its error check read with what that reading named: a base that draws draws once. */
const takingNoted =
  (noted: NotedBase, referenceOf: ReferenceOf): ReferenceOf =>
  (text) =>
    noted.reference !== undefined && stripOuterParens(text.trim()).trim() === noted.text ? noted.reference : referenceOf(text);

/** How a range argument read ahead for its error is calculated: its value, a failure as the error it is. */
export type RangeRead = (arg: string) => FormulaValue;

/** A reading of TRIMRANGE's range for its error that keeps a value the call may answer rather than read again
 *  (`readKeeping`'s rule: no error, no draw, permitted names only). */
export function keptRangeRead(context: EvaluatorContext): { read: RangeRead; kept: () => FormulaValue | undefined } {
  const kept: { value?: FormulaValue } = {};
  const keep = (value: FormulaValue): void => {
    kept.value = value;
  };
  return { read: (arg) => readKeeping(arg, (text) => tableValueOf(text, context), context.currentCell, keep), kept: () => kept.value };
}

/** The value of `arg`, a table kept whole, or the error it fails with. */
function tableValueOf(arg: string, context: EvaluatorContext): FormulaValue {
  if (!context.evaluateValue) return valueOf(arg, context);
  try {
    return context.evaluateValue(arg);
  } catch (failure) {
    if (isFormulaError(failure)) return spreadsheetError(failure.display);
    throw failure;
  }
}

/** The error a reference function answers for an argument whose computed range fails, if any. */
function rangeArgumentError(name: string, args: string[], context: EvaluatorContext, evaluate?: RangeRead, noted?: NotedBase): SpreadsheetError | undefined {
  const failed = errorAtRangeArgument(
    name,
    args,
    () => undefined,
    (arg) => computedRangeError(arg, offsetReading(context, evaluate, noted)),
  );
  return failed === undefined ? undefined : spreadsheetError(failed);
}

/** OFFSET(reference, rows, cols, [height], [width]) as the reference it names, or its error; a reference a
 *  call answers is read through `referenceOf`. A base that is a drawn table, or such an OFFSET, is left as written
 *  (null) where `leavesDraws`. */
function offsetReference(
  args: string[],
  context: EvaluatorContext,
  referenceOf?: ReferenceOf,
  _readRange?: RangeRead,
  leavesDraws = false,
): string | SpreadsheetError | null {
  const refused = refusedOffset(args, leavesDraws);
  if (refused !== undefined) return refused;
  // Read inline, scope included, rather than through a helper: a chain of OFFSET cells costs no more stack than it did.
  const lifted = liftedIndexCall(args[0] ?? "");
  const read: { base?: RangeBounds | SpreadsheetError | null } = {};
  if (lifted !== null) enterReadAheadArgument(context.currentCell, lifted);
  try {
    const noted: NotedBase = {};
    read.base =
      rangeArgumentError("OFFSET", args, context, undefined, noted) ??
      offsetBase(stripOuterParens(args[0] ?? ""), referenceOf && takingNoted(noted, referenceOf));
  } finally {
    if (lifted !== null) leaveReadAheadArgument();
  }
  const { base = null } = read;
  if (base === null) return unnamedBaseAnswer(args[0] ?? "", context, leavesDraws);
  if (isSpreadsheetErrorValue(base)) return base;
  const [rows, cols, height, width] = [numberAt(args, 1, context, 0), numberAt(args, 2, context, 0), numberAt(args, 3, context), numberAt(args, 4, context)];
  const error = [rows, cols, height, width].find(isSpreadsheetErrorValue);
  if (error) return error;
  const moved = offsetBounds(base, { rows: numberOnly(rows) ?? 0, cols: numberOnly(cols) ?? 0, height: numberOnly(height), width: numberOnly(width) });
  return moved ? referenceText(moved) : REF_ERROR;
}

/** #VALUE! for OFFSET's arguments miscounted, null for one left as written (`leavesDraws`, its base an OFFSET of a drawn
 *  table), else undefined. */
function refusedOffset(args: readonly string[], leavesDraws: boolean): SpreadsheetError | null | undefined {
  if (args.length < OFFSET_ARGS.min || args.length > OFFSET_ARGS.max) return VALUE_ERROR;
  return leavesDraws && isDrawingOffsetCall(stripOuterParens(args[0] ?? "")) ? null : undefined;
}

/** What OFFSET answers for a base naming no reference: #VALUE!, or for a drawn table its value's error, drawn in the
 *  call's turn only (left as written, null, where `leavesDraws`). */
function unnamedBaseAnswer(base: string, context: EvaluatorContext, leavesDraws: boolean): SpreadsheetError | null {
  if (!isDrawingOffsetBase(base)) return VALUE_ERROR;
  if (leavesDraws) return null;
  const value = tableValueOf(stripOuterParens(base.trim()), context);
  return isSpreadsheetErrorValue(value) ? value : VALUE_ERROR;
}

/** `base` without its brackets when it is one INDEX call lifting over its positions with an area written other than a
 *  plain number, whose area its reading keeps (`liftedIndexReference`): OFFSET reads it in a scope of its own
 *  (readAheadValues.ts), so the area its error check reads is the one it resolves. Null for anything else. */
export function liftedIndexCall(base: string): string | null {
  const call = drawnAreaIndexCall(base);
  return call !== null && call.args.length >= 2 && liftsOverPositions(call.args) ? call.text : null;
}

/** `base` without its brackets when it is one INDEX call not lifting over its positions, with its area written other than a
 *  plain number; null for anything else. */
const plainDrawnAreaIndexCall = (base: string): string | null => (liftedIndexCall(base) === null ? (drawnAreaIndexCall(base)?.text ?? null) : null);

/** `base` without its brackets, and its arguments, when it is one INDEX call with its area written other than a plain number. */
function drawnAreaIndexCall(base: string): { text: string; args: string[] } | null {
  const text = stripOuterParens(base).trim();
  const open = text.indexOf("(");
  if (!WHOLE_INDEX_CALL.test(text) || closingBracket(blankedLiterals(text), open) !== text.length - 1) return null;
  const args = parseFunctionArgs(text.slice(open + 1, -1));
  const area = (args[INDEX_AREA_ARGUMENT] ?? "").trim();
  return area !== "" && !PLAIN_NUMBER.test(area) ? { text, args } : null;
}

// Readers that read a range in a scope; SINGLE still reads a range end twice in its own (#803).
const KEEPING_READER = /^(?:SUM|COUNTA|SINGLE)\(/i;
// Readers that read TRIMRANGE of an INDEX not lifting in a scope; SINGLE reads its area again in its own.
const PLAIN_INDEX_KEEPING_READER = /^(?:SUM|COUNTA)\(/i;

/** Which INDEX calls a scoped read keeps the draw of, and the readers around that read that keep it. */
interface DrawnIndexReading {
  readonly indexCall: (call: string) => string | null;
  readonly readers: RegExp;
}

// An INDEX lifting over its positions, alone, as a range end or under TRIMRANGE.
const LIFTED_INDEX_READING: DrawnIndexReading = { indexCall: liftedIndexCall, readers: KEEPING_READER };
// An INDEX not lifting, its area written other than a plain number, under TRIMRANGE.
const PLAIN_INDEX_READING: DrawnIndexReading = { indexCall: plainDrawnAreaIndexCall, readers: PLAIN_INDEX_KEEPING_READER };
// A TRIMRANGE mode written as a whole number, or left out.
const PLAIN_MODE = /^\s*\d*\s*$/;
// An INDEX position written as a number or an array constant of numbers.
const PLAIN_POSITION = /^\s*(?:-?\d+|\{[\d\s.,;-]*\})\s*$/;
// An INDEX area drawn by RAND through INT, ROUND and arithmetic on whole numbers, in a spelling the evaluator keeps.
const DRAWN_AREA_CALLS = /INT\(|ROUND\(|RAND\(\)/gi;
const DRAWN_AREA_LEFT = /^[\d\s+\-*/(),]*$/;
const SIGN_OPERAND = /(?:^|[(,+\-*/])\s*[+-]/;
// INDEX with its reference, row, column and area.
const LIFTED_INDEX_ARGS = 4;

/** `text` without the call around it whose `(` follows `name` and whose `)` ends it, or null when `text` is not one. */
function insideCall(text: string, name: RegExp): string | null {
  const trimmed = text.trim();
  const opener = name.exec(trimmed);
  const open = opener === null ? -1 : opener[0].length - 1;
  return open !== -1 && closingBracket(blankedLiterals(trimmed), open) === trimmed.length - 1 ? trimmed.slice(open + 1, -1) : null;
}

/** Whether `text` is TRIMRANGE of `call` alone, its modes written plainly or left out. */
function trimsCallAlone(text: string, call: string): boolean {
  const inner = insideCall(text, /^TRIMRANGE\(/i);
  const [range, ...modes] = inner === null ? [] : parseFunctionArgs(inner);
  return range?.trim() === call && modes.length <= TRIMRANGE_ARGS.max - 1 && modes.every((mode) => PLAIN_MODE.test(mode));
}

/** Whether `text` is a range of one sheet whose end is `call`. */
const endsRangeAt = (text: string, call: string): boolean => {
  const at = text.indexOf(call);
  return at !== -1 && isSoleRangeReference(`${text.slice(0, at)}A1${text.slice(at + call.length)}`.trim());
};

/** Whether `area` draws by RAND through INT, ROUND and arithmetic on whole numbers, with no sign operator. */
const isPlainDrawnArea = (area: string): boolean =>
  /RAND\(\)/i.test(area) && DRAWN_AREA_LEFT.test(area.replace(DRAWN_AREA_CALLS, "")) && !SIGN_OPERAND.test(area);

/** Whether `call` is INDEX with plain positions and an area drawn plainly (`isPlainDrawnArea`), read once in its scope. */
function isPlainLiftedIndex(call: string): boolean {
  const args = parseFunctionArgs(insideCall(call, /^INDEX\(/i) ?? "");
  const [, row = "", column = "", area = ""] = args;
  return args.length === LIFTED_INDEX_ARGS && [row, column].every((position) => PLAIN_POSITION.test(position)) && isPlainDrawnArea(area);
}

/** Whether a cell formula reads `call` again in a scope keeping its draw: TRIMRANGE of it or a range ending at it, alone
 *  or the one argument of a keeping reader, the call a plainly written INDEX (`isPlainLiftedIndex`). */
function keepsItsDraw(formula: string, call: string, readers: RegExp): boolean {
  const written = formula.trim().replace(/^=/, "");
  const read = insideCall(written, readers) ?? written;
  return isPlainLiftedIndex(call) && (trimsCallAlone(read, call) || endsRangeAt(read, call));
}

/** The formula the cell being calculated holds, as written ("" when unknown). */
export function ownFormula(context: EvaluatorContext): string {
  const cell = context.currentCell;
  if (cell === undefined || context.cellFormula === undefined) return "";
  const sheet = context.currentSheet === undefined ? "" : `${quotedSheetName(context.currentSheet)}!`;
  return context.cellFormula(`${sheet}${indexToColumn(cell.col)}${cell.row + 1}`) ?? "";
}

/** Whether `call`, read for a reference outside any reader's scope, is an INDEX `reading` takes (a lifted one,
 *  `liftedIndexCall`, unless told otherwise) that answers anew, in a cell whose own formula reads it again in a scope
 *  keeping its draw (`keepsItsDraw`, through `reading`'s readers): read here its area would be drawn once more, so it is left for that read. Every other
 *  formula, and a part evaluated apart from its cell's formula, reads it here, as before. */
function leftForItsScope(call: string, context: EvaluatorContext, reading: DrawnIndexReading = LIFTED_INDEX_READING): boolean {
  const lifted = reading.indexCall(call);
  if (lifted === null || readsInScope(context.currentCell) || answersAlikeAhead(lifted)) return false;
  // The cell's own formula as the evaluator reads it, its literal unions written, where it was read so.
  return keepsItsDraw(ownFormulaRead(context) ?? ownFormula(context), call, reading.readers);
}

/** INDIRECT(ref_text, [a1]) as the reference it names, or its error. */
function indirectReference(args: string[], context: EvaluatorContext): string | SpreadsheetError {
  if (args.length < 1 || args.length > 2) return VALUE_ERROR;
  const text = valueOf(args[0] ?? "", context);
  if (isSpreadsheetErrorValue(text)) return text;
  const isA1 = args[1] === undefined || args[1].trim() === "" ? true : logicalOf(valueOf(args[1], context));
  if (isSpreadsheetErrorValue(isA1)) return isA1;
  if (typeof text !== "string") return REF_ERROR;
  return namedByText(isA1 ? withSheetNamedOnceAtEnds(text) : withSheetNamedOnceInR1C1(text), isA1, context);
}

/** Whole columns or rows bounded to their sheet's data; #REF! when that sheet does not exist, which
 *  bounding leaves as written. */
function boundedWhole(whole: string, context: EvaluatorContext): string | SpreadsheetError {
  if (!context.boundWholeReferences) return whole;
  const bounded = context.boundWholeReferences(whole);
  return bounded === whole ? REF_ERROR : bounded;
}

/** The reference a defined name spelled by INDIRECT's text stands for; null when the text is no defined name or its
 *  definition is no reference (a constant, a formula or a LAMBDA), which INDIRECT then reads as written. */
function definedReference(text: string, context: EvaluatorContext): string | null {
  if (context.definedNames === undefined) return null;
  const written = stripOuterParens(withDefinedNames(text, context.definedNames));
  return written !== text && isSoleReference(written) ? written : null;
}

/** The reference INDIRECT's text names (a sheet at both ends of a range named once, a defined name its reference), or #REF!.
 *  A name's definition is written in A1 whatever the a1 flag says, which governs only a cell reference's reading. */
function namedByText(written: string, isA1: boolean, context: EvaluatorContext): string | SpreadsheetError {
  const defined = definedReference(written, context);
  return defined === null ? referenceByText(written, isA1, context) : referenceByText(defined, true, context);
}

/** The reference `text` spells in A1 or R1C1, or #REF!. */
function referenceByText(text: string, isA1: boolean, context: EvaluatorContext): string | SpreadsheetError {
  const whole = indirectWholeText(text, isA1, context.currentCell);
  if (whole !== undefined) return whole === null ? REF_ERROR : boundedWhole(whole, context);
  const bounds = indirectBounds(text, isA1, context.currentCell);
  if (bounds) return referenceText(bounds);
  return isA1 && text === text.trim() && isSoleReference(text) && !reachesPastGrid(text) ? text : REF_ERROR;
}

const TRIMRANGE_ARGS = { min: 1, max: 3 };
const TRIM_BOTH: TrimMode = 3;

/** A TRIMRANGE trim argument as a mode, 3 (both edges) when left out; #VALUE! outside 0 to 3. */
function trimModeAt(args: string[], index: number, context: EvaluatorContext): TrimMode | SpreadsheetError {
  const value = numberAt(args, index, context, TRIM_BOTH);
  if (value === undefined || isSpreadsheetErrorValue(value)) return value ?? TRIM_BOTH;
  return trimModeOf(value) ?? VALUE_ERROR;
}

/** `trimModeAt` in a scope of its own, so a mode written like the range does not take what the range's reading kept. */
function scopedTrimModeAt(args: string[], index: number, context: EvaluatorContext): TrimMode | SpreadsheetError {
  enterReadAheadArgument(context.currentCell, args[index] ?? "");
  try {
    return trimModeAt(args, index, context);
  } finally {
    leaveReadAheadArgument();
  }
}

/** A mode with no call in it (left out, or no `(` but in a quoted sheet name) can take nothing and needs no scope. */
const callsNothing = (mode: string | undefined): boolean => mode === undefined || !mode.includes("(") || isSoleReference(mode.trim());

/** Whether the cell at (row, col) of `bounds`' sheet holds something, as the calculator tells it. */
const filledOn =
  (bounds: RangeBounds, context: EvaluatorContext) =>
  (row: number, col: number): boolean =>
    !(context.isCellEmpty?.(referenceText({ ...bounds, startRow: row, endRow: row, startCol: col, endCol: col })) ?? false);

/** TRIMRANGE's trim modes, rows then columns, or the first error of them. */
export function trimRangeModes(args: string[], context: EvaluatorContext): [TrimMode, TrimMode] | SpreadsheetError {
  // Chosen here, not in a helper, so a chain of cells through a mode that calls nothing costs no extra frame.
  const rowMode = callsNothing(args[1]) ? trimModeAt(args, 1, context) : scopedTrimModeAt(args, 1, context);
  const colMode = callsNothing(args[2]) ? trimModeAt(args, 2, context) : scopedTrimModeAt(args, 2, context);
  if (isSpreadsheetErrorValue(rowMode)) return rowMode;
  return isSpreadsheetErrorValue(colMode) ? colMode : [rowMode, colMode];
}

/** TRIMRANGE(range, [trim_rows], [trim_cols]) as the reference it trims to, or its error: #REF! when
 *  no cell of the range holds anything. Null when the range names no reference: an array is
 *  trimmed by the function itself. The range read ahead for its error is read through `readRange`. */
function trimRangeReference(args: string[], context: EvaluatorContext, _referenceOf?: ReferenceOf, readRange?: RangeRead): string | SpreadsheetError | null {
  if (args.length < TRIMRANGE_ARGS.min || args.length > TRIMRANGE_ARGS.max) return VALUE_ERROR;
  // Read inline, scope included, as OFFSET's base is: a chain of cells costs no more stack than it did.
  const lifted = readsArgument(context.currentCell, `TRIMRANGE(${args.join(",")})`) ? liftedIndexCall(args[0] ?? "") : null;
  const read: { failed?: SpreadsheetError } = {};
  // A probe repeated before the call's own calculation takes what an earlier one handed out, and hands it on again.
  if (lifted !== null) enterReadAheadArgumentOf(context.currentCell, lifted, `TRIMRANGE(${lifted})`);
  try {
    read.failed = rangeArgumentError("TRIMRANGE", args, context, readRange);
  } finally {
    if (lifted !== null) leaveReadAheadArgumentHanding(`TRIMRANGE(${lifted})`);
  }
  const { failed } = read;
  if (failed !== undefined) return failed;
  const reference = stripOuterParens(args[0] ?? "");
  const bounds = isSoleReference(reference) ? referenceBounds(reference) : null;
  if (!bounds) return null;
  const modes = trimRangeModes(args, context);
  if (isSpreadsheetErrorValue(modes)) return modes;
  const trimmed = trimmedBounds(bounds, filledOn(bounds, context), modes, context.sheetExtentOf?.(reference) ?? undefined);
  return trimmed ? referenceText(trimmed) : REF_ERROR;
}

/** The reference a TRIMRANGE call with `args` trims to, or the error code it answers; null when its
 *  range names no reference. */
export function trimmedReference(args: string[], context: EvaluatorContext, readRange?: RangeRead): string | null {
  const reference = trimRangeReference(args, context, undefined, readRange);
  return reference === null || typeof reference === "string" ? reference : reference.code;
}

/** ANCHORARRAY(reference) as the reference of the area its one cell's formula answered into: the cell
 *  itself for one value, the cells its table spilled into for a table. #SPILL! for a table that could not
 *  spill; #REF! for a reference of more than one cell or a cell holding no formula; null when it names no reference. */
function anchorArrayReference(args: string[], context: EvaluatorContext): string | SpreadsheetError | null {
  if (args.length !== 1) return VALUE_ERROR;
  const reference = stripOuterParens(args[0] ?? "");
  const written = loneWrittenError(reference);
  if (written !== undefined) return spreadsheetError(written);
  const bounds = isSoleReference(reference) ? referenceBounds(reference) : null;
  if (!bounds) return null;
  if (bounds.startRow !== bounds.endRow || bounds.startCol !== bounds.endCol) return REF_ERROR;
  const area = context.spillAreaOf?.(reference) ?? null;
  return area
    ? referenceText({ sheetPrefix: bounds.sheetPrefix, startRow: area.top + 1, endRow: area.bottom + 1, startCol: area.left, endCol: area.right })
    : spillReadFailure(context.getCellValue(reference));
}

/** The reference ANCHORARRAY answers for the anchor written `anchor`, or the error code it answers:
 *  #VALUE! for an anchor that names no reference. */
export function spilledReference(anchor: string, context: EvaluatorContext): string {
  const reference = anchorArrayReference([anchor], context) ?? VALUE_ERROR;
  return typeof reference === "string" ? reference : reference.code;
}

type ReferenceOfCall = (
  args: string[],
  context: EvaluatorContext,
  referenceOf?: ReferenceOf,
  readRange?: RangeRead,
  leavesDraws?: boolean,
) => string | SpreadsheetError | null;

const REFERENCE_OF_CALL: Readonly<Record<string, ReferenceOfCall>> = {
  OFFSET: offsetReference,
  INDIRECT: indirectReference,
  TRIMRANGE: trimRangeReference,
  ANCHORARRAY: anchorArrayReference,
};

/** The text a reference call is replaced by: its reference, or its error written out; the call as
 *  written when it names no reference (TRIMRANGE of an array) or is left for its own turn (an OFFSET whose base draws). `referenceOf` reads the reference a call
 *  answers where OFFSET's reference is one; `readRange` reads TRIMRANGE's range for its error. */
export function resolvedCall(
  name: string,
  argumentText: string,
  context: EvaluatorContext,
  referenceOf?: ReferenceOf,
  readRange?: RangeRead,
  leavesDraws = false,
): string {
  const args = argumentText.trim() === "" ? [] : parseFunctionArgs(argumentText);
  const reference = missingSheetChecked(
    name,
    args,
    (REFERENCE_OF_CALL[name.toUpperCase()] ?? indirectReference)(args, context, referenceOf, readRange, leavesDraws),
    context,
  );
  if (reference === null) return `${name}(${argumentText})`;
  return typeof reference === "string" ? reference : reference.code;
}

/** The reference a call answers, or its error: #REF! when a missing sheet stands where the call reads every time. */
function missingSheetChecked(
  name: string,
  args: string[],
  reference: string | SpreadsheetError | null,
  context: EvaluatorContext,
): string | SpreadsheetError | null {
  if (reference === null || typeof reference === "string") return reference;
  return missingSheetBehindError(name, args, reference, (arg) => namesMissingSheet(arg, context.sheetNames)) === undefined ? reference : REF_ERROR;
}

/** area_num as a number or its error, 1 when left out, its value pushed to `areaRead`: taken from an
 *  earlier reading of the same call by the same reader where there is one (readAheadValues.ts). */
function areaNumberAt(args: string[], context: EvaluatorContext, areaRead: FormulaValue[]): number | SpreadsheetError | undefined {
  const text = args[INDEX_AREA_ARGUMENT];
  if (text === undefined || text.trim() === "") return numberAt(args, INDEX_AREA_ARGUMENT, context, 1);
  const value = takeReadAhead(context.currentCell, indexAreaKey(args))?.value ?? valueOf(text, context);
  areaRead.push(value);
  return numberOrError(scalarOf(value), context);
}

const indexAreaKey = (args: string[]): string => readAheadKey("INDEX", args, INDEX_AREA_ARGUMENT);
const PLAIN_NUMBER = /^-?\d+(?:\.\d+)?$/;

/** The area INDEX(reference, row, [column], [area_num]) picks from: area_num's area of a union, the
 *  first when left out; its error, #VALUE! below 1 and #REF! past the last. Null for no reference. */
function indexedReference(args: string[], context: EvaluatorContext, areaRead?: FormulaValue[]): string | SpreadsheetError | null {
  const areas = unionPieces(args[0] ?? "");
  if (areas === null || args.length > INDEX_MOST_ARGUMENTS) return null;
  // Called directly where nothing is kept, so a chain of cells costs no more stack than it did.
  const areaNumber = areaRead === undefined ? numberAt(args, INDEX_AREA_ARGUMENT, context, 1) : areaNumberAt(args, context, areaRead);
  if (areaNumber === undefined || isSpreadsheetErrorValue(areaNumber)) return areaNumber ?? null;
  const area = Math.trunc(areaNumber);
  if (area < 1) return VALUE_ERROR;
  return areas[area - 1] ?? REF_ERROR;
}

/** Which picks INDEX is followed to a reference for: only one cell (where it ends a range), or any
 *  rectangle (where a function reads the reference itself, `ROW(INDEX(A1:B3,0,2))`). */
export type IndexPick = "cell" | "area";

/** INDEX lifting over its positions, taken element by element: only the error its area answers, else null. A written
 *  area is calculated again there, so its reading, an error too, is kept for that calculation to take; a plain number is not. */
function liftedIndexReference(args: string[], context: EvaluatorContext): SpreadsheetError | null {
  const areaRead = PLAIN_NUMBER.test((args[INDEX_AREA_ARGUMENT] ?? "").trim()) ? undefined : [];
  const reference = indexedReference(args, context, areaRead);
  areaRead?.forEach((value) => keepReadAhead(context.currentCell, indexAreaKey(args), value, `INDEX(${args.join(",")})`));
  return reference === null || isSpreadsheetErrorValue(reference) ? reference : null;
}

/** INDEX(reference, row, [column]) as the reference of the cells it picks, when it picks a rectangle
 *  of a written reference; null when it does not (a table, an array), so the call is left as written. */
const indexReference = (args: string[], context: EvaluatorContext, pick: IndexPick): string | SpreadsheetError | null =>
  missingSheetChecked(
    "INDEX",
    args,
    args.length >= 2 && liftsOverPositions(args) ? liftedIndexReference(args, context) : pickedIndexReference(args, context, pick),
    context,
  );

/** Whether a picked INDEX keeps the area it reads: a position written as a range is taken element by element once the
 *  reference is refused, and that calculation reads a written area again; a plain-number area is not kept. */
function keepsPickedArea(args: string[]): boolean {
  const area = (args[INDEX_AREA_ARGUMENT] ?? "").trim();
  return area !== "" && !PLAIN_NUMBER.test(area) && args.slice(1, INDEX_AREA_ARGUMENT).some(isSoleRangeReference);
}

function pickedIndexReference(args: string[], context: EvaluatorContext, pick: IndexPick): string | SpreadsheetError | null {
  const areaRead = keepsPickedArea(args) ? [] : undefined;
  const reference = indexedReference(args, context, areaRead);
  areaRead?.forEach((value) => keepReadAhead(context.currentCell, indexAreaKey(args), value, `INDEX(${args.join(",")})`));
  if (reference === null || isSpreadsheetErrorValue(reference)) return reference;
  const bounds = isSoleReference(reference) ? referenceBounds(reference) : null;
  if (!bounds || args.length < 2) return null;
  const [first, second] = [numberAt(args, 1, context, 0), numberAt(args, 2, context)];
  const error = [first, second].find(isSpreadsheetErrorValue);
  if (error) return error;
  const column = second === undefined ? undefined : snappedToWhole(Number(second));
  const { rowNum, colNum } = indexPositions(tableShape(bounds), snappedToWhole(Number(first)), column);
  const span = resolveIndexSpan(bounds, rowNum, colNum);
  if (!span) return positionOutsideError(Math.min(rowNum, colNum), "index");
  return pickedReference({ sheetPrefix: bounds.sheetPrefix, ...span }, pick);
}

/** The reference of the rectangle INDEX picked, or null when it is more than one cell and only one is followed. */
function pickedReference(span: RangeBounds, pick: IndexPick): string | null {
  if (span.endRow < span.startRow || span.endCol < span.startCol) return null;
  if (pick === "cell" && (span.startRow !== span.endRow || span.startCol !== span.endCol)) return null;
  return referenceText(span);
}

const WHOLE_INDEX_CALL = /^INDEX\s*\(/i;

/** The reference of the cell an INDEX call `text`, whole, picks from a written reference, or the error
 *  code it answers; null for any other text and for an INDEX that picks a table or reads an array. */
export function indexCallReference(text: string, context: EvaluatorContext, pick: IndexPick = "cell"): string | null {
  const open = text.indexOf("(");
  if (!WHOLE_INDEX_CALL.test(text) || closingBracket(blankedLiterals(text), open) !== text.length - 1) return null;
  const reference = indexReference(parseFunctionArgs(text.slice(open + 1, -1)), context, pick);
  return reference === null || typeof reference === "string" ? reference : reference.code;
}

const WHOLE_REFERENCE_CALL = /^(OFFSET|INDIRECT)\s*\(/i;

/** The reference an OFFSET or INDIRECT call `text`, whole, names, or the error code it answers (#REF! for a sheet the
 *  workbook does not have); null for any other text, or one that answers anew, which is read in its written turn. A
 *  reference OFFSET moves from may be a call's, read through `referenceOf`. */
export function referenceCallAnswer(text: string, context: EvaluatorContext, referenceOf?: ReferenceOf): string | null {
  const name = WHOLE_REFERENCE_CALL.exec(text)?.[1];
  const open = text.indexOf("(");
  if (name === undefined || closingBracket(blankedLiterals(text), open) !== text.length - 1) return null;
  if (!answersAlikeReadAhead(text, blankedLiterals(text))) return null;
  const reference = resolvedCall(name, text.slice(open + 1, -1), context, referenceOf);
  return namesMissingSheet(reference, context.sheetNames) ? REF_ERROR.code : reference;
}

const INDEX_CALL = /(?<![\w.$])INDEX\s*\(/gi;

/** `before`, `reference` and `after` joined, the spaces beside a range operator next to the reference
 *  dropped (`A1 : A2` is not read as a range here). In a chain naming a sheet the reference keeps its sheet, the
 *  formula's own (`own`) when it names none (rangeOperandBrackets.ts). */
export function joinedAtRangeOperator(before: string, reference: string, after: string, own: string | undefined): string {
  const head = before.trimEnd().endsWith(":") ? before.trimEnd() : before;
  const tail = after.trimStart().startsWith(":") ? after.trimStart() : after;
  return joinedOnSheets(head, reference, tail, own ?? null) ?? head + reference + tail;
}

/** How a pass reads the cell: its whole formula as written, a piece of a cell that draws nothing, or a piece of one
 *  that draws, whose draws a rewrite may already have taken out of the text. */
type CellReading = "whole" | "piece of drawless" | "piece of drawing";

const cellReading = (formula: string, context: EvaluatorContext): CellReading => {
  const written = context.rootFormula?.replace(/^=/, "").trim();
  if (written === formula.replace(/^=/, "").trim()) return "whole";
  return written !== undefined && answersAlikeAhead(written) ? "piece of drawless" : "piece of drawing";
};

/** Whether an INDEX range end over a bracketed reference or union on this sheet (its arguments `args`) is read ahead as
 *  the area it picks rather than one cell: when its picks draw nothing and no draw can have been rewritten away, or call
 *  one draw among number functions where the cell's whole formula draws nothing else (`around` it). */
function picksAreaAtRangeEnd(args: readonly string[], around: string, reading: CellReading): boolean {
  const [base = "", ...picks] = args;
  if (unionPieces(base) === null || base.includes("!") || picks.some((pick) => pick.includes("{"))) return false;
  if (picks.every(answersAlikeAhead)) return reading !== "piece of drawing";
  return reading === "whole" && positionsDrawOnce(picks) && answersAlikeAhead(around);
}

/** Whether the INDEX range end whose bracket opens at `open` (its name at `start`) is read ahead as an area: judged on
 *  the arguments as written in `formula` (its bracket closes `writtenCloses`), not as a nested rewrite left them. */
function readsAreaAsWritten(formula: string, writtenCloses: readonly number[], start: number, open: number, context: EvaluatorContext): boolean {
  const close = writtenCloses[open] ?? -1;
  if (close === -1) return false;
  const around = formula.slice(0, start) + formula.slice(close + 1);
  return picksAreaAtRangeEnd(parseFunctionArgs(formula.slice(open + 1, close)), around, cellReading(formula, context));
}

/** `formula` with each INDEX call that ends a range (`A1:INDEX(A:A,3)`, `INDEX(…):INDEX(…)`) replaced
 *  by the reference it picks: there INDEX answers a reference, as in Excel, not that cell's value. From a
 *  whole row or column only one cell is followed, which would otherwise be built cell by cell; an INDEX
 *  that reads an array is left as written. */
function resolveIndexRanges(formula: string, context: EvaluatorContext, namesChoice: boolean): string {
  const starts = matchesStartingNames(blankedLiterals(formula), INDEX_CALL);
  const isHeld = heldForItsPiece(formula, namesChoice);
  const scanned = scannedText();
  const writtenCloses = closingBrackets(blankedLiterals(formula));
  const resolved = starts.reduceRight((text, match) => {
    const open = (match.index ?? 0) + match[0].length - 1;
    if (isHeld(match.index ?? 0)) return text;
    const close = scanned(text).closes[open] ?? -1;
    if (close === -1 || !besideRangeOperator(text, match.index ?? 0, close + 1)) return text;
    if (leftForItsScope(text.slice(match.index ?? 0, close + 1), context)) return text;
    const args = parseFunctionArgs(text.slice(open + 1, close));
    const reference = indexReference(
      args,
      context,
      isCellReferenceArgument(args[0] ?? "") || readsAreaAsWritten(formula, writtenCloses, match.index ?? 0, open, context) ? "area" : "cell",
    );
    if (reference === null) return text;
    return joinedAtRangeOperator(
      text.slice(0, match.index),
      typeof reference === "string" ? reference : reference.code,
      text.slice(close + 1),
      context.currentSheet,
    );
  }, formula);
  return resolved === formula ? formula : withSheetNamedOnceInEvaluatorForm(resolved);
}

/** `formula` with each OFFSET, INDIRECT and TRIMRANGE call replaced by the reference it names (but one left as written),
 *  innermost first
 *  (the last to start holds no other), and each INDEX call that ends a range by its cell. Text in
 *  string literals is left alone. A TRIMRANGE call that is the whole formula reads its range through `readWholeRange`. */
export function resolveReferenceCalls(writtenFormula: string, context: EvaluatorContext, referenceOf?: ReferenceOf, readWholeRange?: RangeRead): string {
  // A fallback surely left unread is not read ahead: its draws are not taken (drawingFallback.ts).
  const formula = context.unreadFallbacksAsBase?.(writtenFormula) ?? writtenFormula;
  const blanked = blankedLiterals(formula);
  const namesChoice = namesPieceByPieceCall(blanked);
  if (namesChoice && !readsAheadBesideChoice(formula, blanked, referenceOf)) return formula;
  const withIndexRanges = INDEX_CALL_NAMED.test(formula) ? resolveIndexRanges(formula, context, namesChoice) : formula;
  const resolved = resolveOffsetAndIndirect(withIndexRanges, context, namesChoice, { referenceOf, readWholeRange });
  return resolved === withIndexRanges ? resolved : withSheetNamedOnceInEvaluatorForm(resolved);
}

/** Whether the call starting at a position of `formula` is left as written for now, to be read when the piece holding it
 *  is evaluated: in a formula that, as first received (`namesChoice`), names a choosing call or LET, every call an
 *  argument read only when needed holds. A formula naming none holds none. */
function heldForItsPiece(formula: string, namesChoice: boolean): (at: number) => boolean {
  if (!namesChoice) return () => false;
  const held = heldBackPositions(blankedLiterals(formula));
  return (at) => held[at] === true;
}

/** Whether a formula naming a choosing call or LET (`blanked` its literal-blanked text) has its reference calls read
 *  ahead at all. Only when it names one, answers alike each time (the engine evaluates rewritten text again, so a draw
 *  read ahead could change which draw each call takes), hands no function that may answer anew to a helper by name,
 *  and every OFFSET whose reference a call computes is one computedOffsetRule.ts permits, read through `referenceOf`
 *  (any other such base, read ahead or once a nested rewrite has taken the formula's choosing call, may name no
 *  reference where OFFSET's own evaluation answers the error it gives). */
const readsAheadBesideChoice = (formula: string, blanked: string, referenceOf: ReferenceOf | undefined): boolean =>
  (NAMES_A_REFERENCE_CALL.test(formula) || INDEX_CALL_NAMED.test(formula)) &&
  answersAlikeReadAhead(formula, blanked) &&
  (!computesAnOffsetBase(blanked) || (referenceOf !== undefined && computedOffsetsResolveAhead(formula, blanked)));

/** Whether every OFFSET in `formula` whose reference a call computes may be resolved ahead (computedOffsetRule.ts) and
 *  stands where the evaluator reads it: one in a call refused for its argument count is never read. */
function computedOffsetsResolveAhead(formula: string, blanked: string): boolean {
  const closes = closingBrackets(blanked);
  return matchesStartingNames(blanked, OFFSET_CALL).every(({ index = 0, 0: opening }) => {
    const call = formula.slice(index, (closes[index + opening.length - 1] ?? -1) + 1);
    if (!computesAnOffsetBase(blankedLiterals(call))) return true;
    return !standsUnread(blanked, index) && mayResolveComputedOffset(call, (name) => functionRegistry.hasFunction(name));
  });
}

const readsCallsAhead = (formula: string, blanked: string): boolean => !computesAnOffsetBase(blanked) && answersAlikeReadAhead(formula, blanked);

/** Whether `formula`'s reference calls read ahead answer as each would in its written turn, as readsAheadBesideChoice
 *  asks of a formula naming a choosing call: a formula that no longer names one is read with no such check. */
export const readsReferenceCallsAhead = (formula: string): boolean => readsCallsAhead(formula, blankedLiterals(formula));

/** Whether `text` answers alike however often it is read, drawing nothing itself or through a helper handed a name. */
export const answersAlikeAhead = (text: string): boolean => answersAlikeReadAhead(text, blankedLiterals(text));

/** Whether `text` (`blanked` its literal-blanked text) answers alike however often it is read: it calls nothing that
 *  answers anew and hands no such function to a helper by name. */
export const answersAlikeReadAhead = (text: string, blanked: string): boolean =>
  evaluatesAlike(text, (name) => functionRegistry.isBuiltIn(name)) && !handsAnewByName(blanked);

/** Whether a name handed alone as an argument may be a function answering anew once a helper calls it: a draw or the
 *  clock, or a workbook's own function. Read by spelling alone, so a LET or LAMBDA name spelled as one counts too. */
const handsAnewByName = (blanked: string): boolean => namesHandedAlone(blanked).some((name) => answersAnew(name) || isWorkbookFunction(name));

const isWorkbookFunction = (name: string): boolean => functionRegistry.hasFunction(name) && !functionRegistry.isBuiltIn(name);

/** How resolveOffsetAndIndirect reads: a reference a call answers, and the range of a call that is the whole formula. */
interface CallReading {
  readonly referenceOf?: ReferenceOf;
  readonly readWholeRange?: RangeRead;
}

/** Whether the call at `start`..`close` of `text` is all of it, spaces aside. */
const isWholeText = (text: string, start: number, close: number): boolean => text.slice(0, start).trim() === "" && text.slice(close + 1).trim() === "";

/** Whether the call named `name` at `start`..`close` of `text` is a TRIMRANGE whose range is left for its scoped read. */
const leftTrimRange = (name: string, text: string, start: number, close: number, context: EvaluatorContext): boolean => {
  const range = parseFunctionArgs(text.slice(text.indexOf("(", start) + 1, close))[0] ?? "";
  const trimmed = range.trim();
  return name.toUpperCase() === "TRIMRANGE" && (leftForItsScope(trimmed, context) || leftForItsScope(trimmed, context, PLAIN_INDEX_READING));
};

/** Whether a call beside a choosing call, read as `replacement`, is left as written: an OFFSET whose reference a call
 *  computes and that names no single reference, so OFFSET's own evaluation answers its error as on main. */
const leftForOwnEvaluation = (call: string, replacement: string): boolean =>
  !isSoleReference(replacement) && WHOLE_OFFSET_CALL.test(call) && computesAnOffsetBase(blankedLiterals(call));

const WHOLE_OFFSET_CALL = /^OFFSET\s*\(/i;

/** `formula` with each OFFSET, INDIRECT and TRIMRANGE call replaced by the reference it names, but one left as written. */
function resolveOffsetAndIndirect(formula: string, context: EvaluatorContext, namesChoice: boolean, reading: CallReading): string {
  if (!NAMES_A_REFERENCE_CALL.test(formula)) return formula;
  const starts = matchesStartingNames(blankedLiterals(formula), REFERENCE_CALL);
  const isHeld = heldForItsPiece(formula, namesChoice);
  const scanned = scannedText();
  return starts.reduceRight((text, match) => {
    const open = (match.index ?? 0) + match[0].length - 1;
    if (isHeld(match.index ?? 0)) return text;
    const close = scanned(text).closes[open] ?? -1;
    if (close === -1 || leftTrimRange(match[1] ?? "", text, match.index ?? 0, close, context)) return text;
    const readRange = isWholeText(text, match.index ?? 0, close) ? reading.readWholeRange : undefined;
    const beside = besideRangeOperator(text, match.index ?? 0, close + 1);
    const replacement = resolvedCall(match[1] ?? "", text.slice(open + 1, close), context, reading.referenceOf, readRange, !beside);
    if (namesChoice && leftForOwnEvaluation(text.slice(match.index, close + 1), replacement)) return text;
    const [before, after] = [text.slice(0, match.index), text.slice(close + 1)];
    const onSheets = beside ? joinedOnSheets(before, replacement, after, context.currentSheet ?? null) : null;
    return onSheets ?? before + replacement + after;
  }, formula);
}

/** Whether `blanked` holds an OFFSET, INDIRECT, TRIMRANGE, ANCHORARRAY or INDEX call outside `start`..`close` that an
 *  argument read only when needed keeps for its piece: taking the choosing call there would let it be read ahead. */
export function holdsHeldReferenceCall(blanked: string, start: number, close: number): boolean {
  const held = heldBackPositions(blanked);
  const calls = [...matchesStartingNames(blanked, REFERENCE_CALL), ...matchesStartingNames(blanked, INDEX_CALL)];
  return calls.some(({ index = 0 }) => held[index] === true && (index < start || index > close));
}
