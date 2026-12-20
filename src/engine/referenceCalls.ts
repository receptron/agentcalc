/**
 * OFFSET, INDIRECT and TRIMRANGE answer a reference, so each call is replaced by the reference it names before
 * the formula is evaluated (`SUM(OFFSET(A1,1,0,2,1))` → `SUM(A2:A3)`): every function then reads a
 * real reference, ROW and blanks included. The calculator evaluates on demand and keeps no
 * dependency graph, so a reference worked out here is read fresh, its circular reads guarded as any.
 */

import { parseFunctionArgs } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
import { stripOuterParens } from "./outerParens";
import { withDefinedNames } from "./definedNameExpansion";
import { isSoleReference } from "./spillCandidate";
import { answersTable, functionRegistry, numberOrError } from "./registry";
import { snappedToWhole } from "./digitCount";
import { answersAnew, calledNames, evaluatesAlike } from "./answersAlike";
import { logicalOf } from "./logicalValues";
import { isSpreadsheetErrorValue, REF_ERROR, spreadsheetError, VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";
import { isFormulaError } from "./formulaError";
import { unionPieces } from "./referenceAreas";
import { loneWrittenError } from "./errorLiterals";
import { spillReadFailure } from "./spillReadFailure";

// INDEX(reference, row_num, [column_num], [area_num]): where area_num is, and how many arguments there are at most.
const INDEX_AREA_ARGUMENT = 3;
const INDEX_MOST_ARGUMENTS = 4;
import type { CellValue, FormulaValue } from "./types";
import { indirectBounds, indirectWholeText, offsetBounds, referenceBounds, referenceText } from "./referenceArithmetic";
import { trimModeOf, trimmedBounds, type TrimMode } from "./trimRange";
import { positionOutsideError, resolveIndexArea, tableShape, type IndexArea, type RangeBounds } from "./formulaRefs";
import { indexPositions } from "./indexPositions";
import type { EvaluatorContext } from "./evaluatorContext";
import { withSheetNamedOnceAtEnds, withSheetNamedOnceInR1C1 } from "./sheetRangeEnds";
import { withSheetNamedOnceInEvaluatorForm } from "./evaluatorFormReading";
import { computedRangeError, errorAtRangeArgument, mayNameReference, type RangeReading } from "./rangeArguments";
import { reachesPastGrid } from "./offGridReferences";
import { endBeforeSpaces, followsNameCharacter, matchesStartingNames } from "./nameCharacters";
import { isCellReferenceArgument } from "./cellReferenceArgument";
import { besideRangeOperator } from "./rangeOperandValues";
import { joinedOnSheets } from "./rangeOperandBrackets";
import { offsetBase } from "./offsetBase";
import type { ReferenceOf } from "./referenceOf";
import { codeUnits } from "./codeUnits";
import {
  computesAnOffsetBase,
  heldBackPositions,
  holdersInFormulaAt,
  namesHandedAlone,
  namesPieceByPieceCall,
  type LazyArgumentHolder,
} from "./pieceByPieceCalls";
import {
  argumentSpan,
  bracketsPair,
  placeholderTag,
  readsAlikeAhead,
  withPlaceholders,
  withPlaceholdersRestored,
  type SetAsideArgument,
} from "./heldReferenceCalls";
import { withDrawsGivenBack } from "./functions/random";
import { cellsOf } from "./cellArray";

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

/** Whether `text` holds an OFFSET call whose reference is a calculation (`OFFSET(IF(TRUE,A1),0,0)`):
 *  read ahead of its evaluation, such a call names no reference (#VALUE!), though evaluated it does. */
export function holdsOffsetOfCalculation(text: string): boolean {
  const blanked = blankedLiterals(text);
  return matchesStartingNames(blanked, OFFSET_CALL).some((match) => {
    const open = (match.index ?? 0) + match[0].length - 1;
    const close = closingBracket(blanked, open);
    const base = (parseFunctionArgs(text.slice(open + 1, close === -1 ? text.length : close))[0] ?? "").trim();
    return unionPieces(base) === null && loneWrittenError(base) === undefined;
  });
}

/** How OFFSET's reference is read for the error it is. Read ahead, OFFSET follows only an INDEX call to
 *  its reference, so any other call that may name one (`IF(TRUE,C1)`) is left to OFFSET's own reading
 *  rather than evaluated to the value of the cell it names; a draw is not evaluated ahead either. */
const offsetReading = (context: EvaluatorContext): RangeReading => ({
  referenceOf: (arg) => indexCallReference(arg, context, "area"),
  decidedAhead: (arg) =>
    evaluatesAlike(arg, (name) => functionRegistry.isBuiltIn(name)) && (!mayNameReference(arg) || indexCallReference(arg, context, "area") !== null),
  evaluate: (arg) => tableValueOf(arg, context),
  sheetNames: context.sheetNames,
});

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
function rangeArgumentError(name: string, args: string[], context: EvaluatorContext): SpreadsheetError | undefined {
  const failed = errorAtRangeArgument(
    name,
    args,
    () => undefined,
    (arg) => computedRangeError(arg, offsetReading(context)),
  );
  return failed === undefined ? undefined : spreadsheetError(failed);
}

/** OFFSET(reference, rows, cols, [height], [width]) as the reference it names, or its error; a reference a
 *  call answers is read through `referenceOf`. */
function offsetReference(args: string[], context: EvaluatorContext, referenceOf?: ReferenceOf): string | SpreadsheetError {
  if (args.length < OFFSET_ARGS.min || args.length > OFFSET_ARGS.max) return VALUE_ERROR;
  const failed = rangeArgumentError("OFFSET", args, context);
  if (failed !== undefined) return failed;
  const base = offsetBase(stripOuterParens(args[0] ?? ""), referenceOf);
  if (base === null || isSpreadsheetErrorValue(base)) return base ?? VALUE_ERROR;
  const [rows, cols, height, width] = [numberAt(args, 1, context, 0), numberAt(args, 2, context, 0), numberAt(args, 3, context), numberAt(args, 4, context)];
  const error = [rows, cols, height, width].find(isSpreadsheetErrorValue);
  if (error) return error;
  const moved = offsetBounds(base, { rows: numberOnly(rows) ?? 0, cols: numberOnly(cols) ?? 0, height: numberOnly(height), width: numberOnly(width) });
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

/** Whether the cell at (row, col) of `bounds`' sheet holds something, as the calculator tells it. */
const filledOn =
  (bounds: RangeBounds, context: EvaluatorContext) =>
  (row: number, col: number): boolean =>
    !(context.isCellEmpty?.(referenceText({ ...bounds, startRow: row, endRow: row, startCol: col, endCol: col })) ?? false);

/** TRIMRANGE's trim modes, rows then columns, or the first error of them. */
export function trimRangeModes(args: string[], context: EvaluatorContext): [TrimMode, TrimMode] | SpreadsheetError {
  const [rowMode, colMode] = [trimModeAt(args, 1, context), trimModeAt(args, 2, context)];
  if (isSpreadsheetErrorValue(rowMode)) return rowMode;
  return isSpreadsheetErrorValue(colMode) ? colMode : [rowMode, colMode];
}

/** TRIMRANGE(range, [trim_rows], [trim_cols]) as the reference it trims to, or its error: #REF! when
 *  no cell of the range holds anything. Null when the range names no reference: an array is
 *  trimmed by the function itself. */
function trimRangeReference(args: string[], context: EvaluatorContext): string | SpreadsheetError | null {
  if (args.length < TRIMRANGE_ARGS.min || args.length > TRIMRANGE_ARGS.max) return VALUE_ERROR;
  const failed = rangeArgumentError("TRIMRANGE", args, context);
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
export function trimmedReference(args: string[], context: EvaluatorContext): string | null {
  const reference = trimRangeReference(args, context);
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

const REFERENCE_OF_CALL: Readonly<Record<string, (args: string[], context: EvaluatorContext, referenceOf?: ReferenceOf) => string | SpreadsheetError | null>> =
  {
    OFFSET: offsetReference,
    INDIRECT: indirectReference,
    TRIMRANGE: trimRangeReference,
    ANCHORARRAY: anchorArrayReference,
  };

/** The text a reference call is replaced by: its reference, or its error written out; the call as
 *  written when it names no reference (TRIMRANGE of an array). `referenceOf` reads the reference a call
 *  answers where OFFSET's reference is one. */
export function resolvedCall(name: string, argumentText: string, context: EvaluatorContext, referenceOf?: ReferenceOf): string {
  const args = argumentText.trim() === "" ? [] : parseFunctionArgs(argumentText);
  const reference = (REFERENCE_OF_CALL[name.toUpperCase()] ?? indirectReference)(args, context, referenceOf);
  if (reference === null) return `${name}(${argumentText})`;
  return typeof reference === "string" ? reference : reference.code;
}

/** The area INDEX(reference, row, [column], [area_num]) picks from: area_num's area of a union, the
 *  first when left out; its error, #VALUE! below 1 and #REF! past the last. Null for no reference. */
function indexedReference(args: string[], context: EvaluatorContext): string | SpreadsheetError | null {
  const areas = unionPieces(args[0] ?? "");
  if (areas === null || args.length > INDEX_MOST_ARGUMENTS) return null;
  const areaNumber = numberAt(args, INDEX_AREA_ARGUMENT, context, 1);
  if (areaNumber === undefined || isSpreadsheetErrorValue(areaNumber)) return areaNumber ?? null;
  const area = Math.trunc(areaNumber);
  if (area < 1) return VALUE_ERROR;
  return areas[area - 1] ?? REF_ERROR;
}

/** Which picks INDEX is followed to a reference for: only one cell (where it ends a range), or any
 *  rectangle (where a function reads the reference itself, `ROW(INDEX(A1:B3,0,2))`). */
export type IndexPick = "cell" | "area";

/** Whether INDEX's row or column is written with an array (`INDEX(A1:C3,{0},2)`): INDEX then answers
 *  element by element, values rather than a reference. */
const liftsOverPositions = (args: string[]): boolean => args.slice(1, INDEX_AREA_ARGUMENT).some((arg) => answersTable(arg.trim()));

/** INDEX(reference, row, [column]) as the reference of the cells it picks, when it picks a rectangle
 *  of a written reference; null when it does not (a table, an array), so the call is left as written. */
function indexReference(args: string[], context: EvaluatorContext, pick: IndexPick): string | SpreadsheetError | null {
  const reference = indexedReference(args, context);
  if (reference === null || isSpreadsheetErrorValue(reference)) return reference;
  const bounds = isSoleReference(reference) ? referenceBounds(reference) : null;
  if (!bounds || args.length < 2 || liftsOverPositions(args)) return null;
  const [first, second] = [numberAt(args, 1, context, 0), numberAt(args, 2, context)];
  const error = [first, second].find(isSpreadsheetErrorValue);
  if (error) return error;
  const column = second === undefined ? undefined : snappedToWhole(Number(second));
  const { rowNum, colNum } = indexPositions(tableShape(bounds), snappedToWhole(Number(first)), column);
  const area = resolveIndexArea(bounds, rowNum, colNum);
  if (!area) return positionOutsideError(Math.min(rowNum, colNum), "index");
  return pickedReference(bounds.sheetPrefix, area, pick);
}

/** The reference of the rectangle INDEX picked, or null when it is more than one cell and only one is followed. */
function pickedReference(sheetPrefix: string, area: IndexArea, pick: IndexPick): string | null {
  const [startRow, endRow, startCol, endCol] = [area.rows[0], area.rows.at(-1), area.colIndexes[0], area.colIndexes.at(-1)];
  if (startRow === undefined || endRow === undefined || startCol === undefined || endCol === undefined) return null;
  if (pick === "cell" && (startRow !== endRow || startCol !== endCol)) return null;
  return referenceText({ sheetPrefix, startRow, endRow, startCol, endCol });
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

const INDEX_CALL = /(?<![\w.$])INDEX\s*\(/gi;

/** `before`, `reference` and `after` joined, the spaces beside a range operator next to the reference
 *  dropped (`A1 : A2` is not read as a range here). In a chain naming a sheet the reference keeps its sheet, the
 *  formula's own (`own`) when it names none (rangeOperandBrackets.ts). */
export function joinedAtRangeOperator(before: string, reference: string, after: string, own: string | undefined): string {
  const head = before.trimEnd().endsWith(":") ? before.trimEnd() : before;
  const tail = after.trimStart().startsWith(":") ? after.trimStart() : after;
  return joinedOnSheets(head, reference, tail, own ?? null) ?? head + reference + tail;
}

/** `formula` with each INDEX call that ends a range (`A1:INDEX(A:A,3)`, `INDEX(…):INDEX(…)`) replaced
 *  by the reference it picks: there INDEX answers a reference, as in Excel, not that cell's value. From a
 *  whole row or column only one cell is followed, which would otherwise be built cell by cell; an INDEX
 *  that reads an array is left as written. */
function resolveIndexRanges(formula: string, context: EvaluatorContext, namesChoice: boolean): string {
  const starts = matchesStartingNames(blankedLiterals(formula), INDEX_CALL);
  const isHeld = heldForItsPiece(formula, namesChoice);
  const scanned = scannedText();
  const resolved = starts.reduceRight((text, match) => {
    const open = (match.index ?? 0) + match[0].length - 1;
    if (isHeld(match.index ?? 0)) return text;
    const close = scanned(text).closes[open] ?? -1;
    if (close === -1 || !besideRangeOperator(text, match.index ?? 0, close + 1)) return text;
    const args = parseFunctionArgs(text.slice(open + 1, close));
    const reference = indexReference(args, context, isCellReferenceArgument(args[0] ?? "") ? "area" : "cell");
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

/** `formula` with every OFFSET, INDIRECT and TRIMRANGE call replaced by the reference it names, innermost first
 *  (the last to start holds no other), and each INDEX call that ends a range by its cell. Text in
 *  string literals is left alone. */
export function resolveReferenceCalls(formula: string, context: EvaluatorContext, referenceOf?: ReferenceOf): string {
  const blanked = blankedLiterals(formula);
  const namesChoice = namesPieceByPieceCall(blanked);
  if (namesChoice && !readsAheadBesideChoice(formula, blanked)) return formula;
  if (namesChoice) return resolvedByPasses(formula, context, true, referenceOf);
  if (!bracketsPair(blanked) || drawsChart(formula, context)) return resolvedByPasses(formula, context, false, referenceOf);
  const tag = placeholderTag(formula);
  const setAside = unreadArgumentsResolved({ formula, blanked, closes: closingBrackets(blanked) }, context, referenceOf);
  return withPlaceholdersRestored(resolvedByPasses(withPlaceholders(formula, setAside, tag), context, false, referenceOf), setAside, tag);
}

const SPARKLINE_NAMED = /(?<![\w.$])SPARKLINE(?![\w.$])/gi;

// SPARKLINE, called or handed by name, records a chart beside its value, the last drawn per cell, so deciding ahead could
// change which chart shows.
const drawsChart = (formula: string, context: EvaluatorContext): boolean =>
  matchesStartingNames(blankedLiterals(context.definedNames ? withDefinedNames(formula, context.definedNames) : formula), SPARKLINE_NAMED).length > 0;

/** `formula` with its reference calls resolved by the two passes, as they stand. */
function resolvedByPasses(formula: string, context: EvaluatorContext, namesChoice: boolean, referenceOf?: ReferenceOf): string {
  const withIndexRanges = INDEX_CALL_NAMED.test(formula) ? resolveIndexRanges(formula, context, namesChoice) : formula;
  const resolved = resolveOffsetAndIndirect(withIndexRanges, context, namesChoice, referenceOf);
  return resolved === withIndexRanges ? resolved : withSheetNamedOnceInEvaluatorForm(resolved);
}

/** A formula with its literal-blanked text and, for each position, the `)` closing a `(` there. */
interface ScannedFormula {
  readonly formula: string;
  readonly blanked: string;
  readonly closes: readonly number[];
}

/** Each argument an XLOOKUP, FILTER or ISOMITTED standing in the formula itself reads only when needed, in order,
 *  resolved ahead by the passes with its draws given back, when it holds a reference call that may answer anew and the
 *  holder is decided not to read it. The caller writes each as a placeholder the passes leave alone, so it is resolved
 *  once, as the passes resolve it in place, but without draws nothing reads. The holders are disjoint, so each is
 *  decided on the formula as written. */
function unreadArgumentsResolved(scanned: ScannedFormula, context: EvaluatorContext, referenceOf?: ReferenceOf): SetAsideArgument[] {
  return holdersOfCallsAnew(scanned).flatMap((holder) => unreadArgumentResolved(scanned, holder, context, referenceOf) ?? []);
}

/** The holders standing in the formula itself (one each, left to right) of the reference calls the resolver would
 *  resolve ahead whose own text may answer anew. */
function holdersOfCallsAnew(scanned: ScannedFormula): LazyArgumentHolder[] {
  const calls = resolvedAheadCallsAnew(scanned);
  if (calls.length === 0) return [];
  return holdersInFormulaAt(scanned.blanked, calls)
    .filter((holder) => namedAlone(scanned.blanked, holder))
    .sort((left, right) => left.open - right.open);
}

/** Where the reference calls the resolver resolves ahead (OFFSET, INDIRECT, TRIMRANGE, ANCHORARRAY, and INDEX ending a
 *  range) start in the formula, for those whose own text may answer anew. */
function resolvedAheadCallsAnew({ formula, blanked, closes }: ScannedFormula): number[] {
  const calls = [...matchesStartingNames(blanked, REFERENCE_CALL), ...matchesStartingNames(blanked, INDEX_CALL)].map((match) => {
    const start = match.index ?? 0;
    const close = closes[start + match[0].length - 1] ?? -1;
    return { start, end: close + 1, isIndex: /^INDEX/i.test(match[0]) };
  });
  return calls
    .filter(({ start, end, isIndex }) => end > 0 && (!isIndex || besideRangeOperator(formula, start, end)) && !answersAlike(formula.slice(start, end)))
    .map(({ start }) => start);
}

/** Whether `holder`'s name, written before its bracket in literal-blanked text, starts a name: no longer name ends in
 *  it, as the passes read call names. */
function namedAlone(blanked: string, holder: LazyArgumentHolder): boolean {
  const start = endBeforeSpaces(blanked, holder.open) - holder.name.length;
  return start >= 0 && !followsNameCharacter(blanked, start);
}

/** The argument `holder` reads only when needed, its span and its text resolved ahead with draws given back, when its
 *  other arguments answer alike and it is decided not to read that argument. An argument the parser reads otherwise
 *  than its span (malformed text) is left to the passes. */
function unreadArgumentResolved(
  scanned: ScannedFormula,
  holder: LazyArgumentHolder,
  context: EvaluatorContext,
  referenceOf?: ReferenceOf,
): SetAsideArgument | undefined {
  const { formula, blanked } = scanned;
  const close = scanned.closes[holder.open] ?? -1;
  const span = close === -1 ? null : argumentSpan(blanked, holder.open, close, holder.argument);
  const args = close === -1 ? [] : parseFunctionArgs(formula.slice(holder.open + 1, close));
  const argument = span === null ? undefined : formula.slice(span.start, span.end);
  if (span === null || argument?.trim() !== args[holder.argument]?.trim()) return undefined;
  if (!callsOnlyBuiltIns(argument) || !readsAlikeAhead(holder.name, args, answersAlike) || !decidedUnread(holder, args, context)) return undefined;
  const resolved = resolvedWithDrawsGivenBack(argument, context, referenceOf);
  return resolved === undefined ? undefined : { ...span, resolved };
}

/** `argument` as the passes resolve it, its draws given back; undefined when resolving it throws anything, since the
 *  formula's own evaluation then decides which failure, if any, it reports. */
function resolvedWithDrawsGivenBack(argument: string, context: EvaluatorContext, referenceOf?: ReferenceOf): string | undefined {
  try {
    return aheadOfTurn(context, () => withDrawsGivenBack(context.currentCell, () => resolvedByPasses(argument, context, false, referenceOf)).answer);
  } catch {
    return undefined;
  }
}

// Written in place of the argument read only when needed: the holder answers one only when it reads that argument. The
// second tells a cell the holder found equal to the first from one it took from that argument.
const READ_MARKER = "agentcalc:argument read when needed";
const SECOND_READ_MARKER = "agentcalc:argument read when needed, again";

/** Whether the call `holder`, written with `args`, is decided not to read its argument: evaluated as written with that
 *  argument replaced by a marker, drawing nothing, no cell of its answer follows the marker. A failure, or a draw, is
 *  undecided. */
function decidedUnread(holder: LazyArgumentHolder, args: readonly string[], context: EvaluatorContext): boolean {
  const first = markedCells(holder, args, READ_MARKER, context);
  if (first === undefined) return false;
  if (!first.includes(READ_MARKER)) return true;
  const second = markedCells(holder, args, SECOND_READ_MARKER, context);
  return second?.length === first.length && !first.some((cell, at) => cell === READ_MARKER && second[at] === SECOND_READ_MARKER);
}

/** The cells the call `holder` answers with its argument replaced by `marker`, its draws given back; undefined when it
 *  fails or draws, since its own evaluation would then draw otherwise. */
function markedCells(holder: LazyArgumentHolder, args: readonly string[], marker: string, context: EvaluatorContext): readonly FormulaValue[] | undefined {
  const marked = args.map((arg, at) => (at === holder.argument ? `"${marker}"` : arg));
  const probed = aheadOfTurn(context, () => withDrawsGivenBack(context.currentCell, () => answerOrFailure(`${holder.name}(${marked.join(",")})`, context)));
  return probed === undefined || probed.answer === undefined || probed.drew ? undefined : cellsOf(probed.answer);
}

/** `evaluate` run ahead of the formula's own evaluation; undefined, as undecided, when it would read a formula or spilled
 *  cell, or a cell a pending table may reach, which only the formula's own evaluation may do. */
function aheadOfTurn<T>(context: EvaluatorContext, evaluate: () => T): T | undefined {
  if (context.speculate === undefined) return evaluate();
  const { answer, refused } = context.speculate(evaluate);
  return refused ? undefined : answer;
}

/** What `text` answers, a table kept whole; undefined when it throws anything, since the formula's own evaluation then
 *  decides which failure, if any, it reports (an earlier error may win over this one). */
function answerOrFailure(text: string, context: EvaluatorContext): FormulaValue | undefined {
  try {
    return (context.evaluateValue ?? context.evaluateFormula)(text);
  } catch {
    return undefined;
  }
}

/** Whether `text` answers alike each time it is evaluated: it calls no draw, clock or workbook function, nor hands one
 *  to a helper by name. */
const answersAlike = (text: string): boolean => evaluatesAlike(text, (name) => functionRegistry.isBuiltIn(name)) && !handsAnewByName(blankedLiterals(text));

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
 *  and no call computes an OFFSET's reference (read ahead, or once a nested rewrite has taken the formula's choosing
 *  call, such a base names no reference where OFFSET's own evaluation answers the error it gives). */
const readsAheadBesideChoice = (formula: string, blanked: string): boolean =>
  (NAMES_A_REFERENCE_CALL.test(formula) || INDEX_CALL_NAMED.test(formula)) &&
  !computesAnOffsetBase(blanked) &&
  evaluatesAlike(formula, (name) => functionRegistry.isBuiltIn(name)) &&
  !handsAnewByName(blanked);

/** Whether a name handed alone as an argument may be a function answering anew once a helper calls it: a draw or the
 *  clock, or a workbook's own function. Read by spelling alone, so a LET or LAMBDA name spelled as one counts too. */
const handsAnewByName = (blanked: string): boolean => namesHandedAlone(blanked).some((name) => answersAnew(name) || isWorkbookFunction(name));

const isWorkbookFunction = (name: string): boolean => functionRegistry.hasFunction(name) && !functionRegistry.isBuiltIn(name);

// A workbook's own function may keep state between calls, which resolving its argument ahead would call out of turn.
const callsOnlyBuiltIns = (text: string): boolean => {
  const blanked = blankedLiterals(text);
  return calledNames(blanked).every((name) => functionRegistry.isBuiltIn(name)) && !namesHandedAlone(blanked).some(isWorkbookFunction);
};

/** `formula` with every OFFSET, INDIRECT and TRIMRANGE call replaced by the reference it names. */
function resolveOffsetAndIndirect(formula: string, context: EvaluatorContext, namesChoice: boolean, referenceOf?: ReferenceOf): string {
  if (!NAMES_A_REFERENCE_CALL.test(formula)) return formula;
  const starts = matchesStartingNames(blankedLiterals(formula), REFERENCE_CALL);
  const isHeld = heldForItsPiece(formula, namesChoice);
  const scanned = scannedText();
  return starts.reduceRight((text, match) => {
    const open = (match.index ?? 0) + match[0].length - 1;
    if (isHeld(match.index ?? 0)) return text;
    const close = scanned(text).closes[open] ?? -1;
    if (close === -1) return text;
    const replacement = resolvedCall(match[1] ?? "", text.slice(open + 1, close), context, referenceOf);
    const [before, after] = [text.slice(0, match.index), text.slice(close + 1)];
    const onSheets = besideRangeOperator(text, match.index ?? 0, close + 1) ? joinedOnSheets(before, replacement, after, context.currentSheet ?? null) : null;
    return onSheets ?? before + replacement + after;
  }, formula);
}
