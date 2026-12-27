/**
 * XLOOKUP and XMATCH: their match and search modes, the search, and what XLOOKUP answers.
 */
import { functionRegistry, numberArgument, answersTable, rawRangeReader, requiredArg, toString, type FunctionHandler, type FunctionContext } from "../registry";
import { binarySearchIndex, firstMatchingText, isNearerOnSide, isSameLookupCell, type LookupCell } from "./lookup-math";
import { compiledPattern, regexTest } from "./regex-math";
import type { CellValue, FormulaValue } from "../types";
import { NA_ERROR, VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { referenceBounds } from "./reference-math";
import { isUnion } from "../referenceAreas";
import { isSoleReference } from "../spillCandidate";
import { xlookupShapeError, type ArrayShape } from "./xlookupShape";
import { lookedUpBounds, lookupDirection } from "../lookedUpReference";
import { referenceText } from "../referenceArithmetic";
import { BLANK_ELEMENT, isBlankElement } from "../blankElement";
import type { RangeBounds } from "../formulaRefs";
import { referenceNamedBy } from "./chosenArgument";
import { readingOnce } from "./readingOnce";
import { tableReadInPlace } from "./drawnArgumentOrder";
import { failsAsLookupArray } from "./lookupArrayError";
import { isFormulaError } from "../formulaError";
import { writesBracket, writesMissingSheet } from "./missingSheetWritten";
import { firstWrittenError } from "../errorLiterals";
import { cellNamed, isWrittenLiteral, literallyChosenReference } from "./literalChoice";
import { takesArgumentCount } from "../functionArity";
import { blankKeepingLookupValue, exactMatchIndex, inclusiveRange, indexedPosition, lookupCells, lookupTable, type LookupTable } from "./lookupReading";

/** The match and search modes XLOOKUP and XMATCH have. */
const XMATCH_MODES = new Set([-1, 0, 1, 2, 3]);
const XMATCH_SEARCHES = new Set([-2, -1, 1, 2]);
const WILDCARD_MODE = 2;
const REGEX_MODE = 3;
const BINARY_SEARCHES = new Set([-2, 2]);

/** XLOOKUP's and XMATCH's modes, truncated, or #VALUE! for one they do not have. Wildcards and
 *  regular expressions have no binary search, so either with search mode 2 or -2 is #VALUE! too. */
function xmatchModes(matchMode: number, searchMode: number): { mode: number; search: number } | SpreadsheetError {
  const [mode, search] = [Math.trunc(matchMode), Math.trunc(searchMode)];
  if (!XMATCH_MODES.has(mode) || !XMATCH_SEARCHES.has(search)) return VALUE_ERROR;
  if ((mode === WILDCARD_MODE || mode === REGEX_MODE) && BINARY_SEARCHES.has(search)) return VALUE_ERROR;
  return { mode, search };
}

/** XLOOKUP's and XMATCH's position from the index, for an exact match (mode 0, or 2 with no
 *  wildcard) searched from either end; undefined to scan, or for a binary search. */
const indexedXlookup = (context: FunctionContext, range: string, lookupValue: LookupCell, matchMode: number, searchMode: number): number | undefined => {
  if ((matchMode !== 0 && matchMode !== WILDCARD_MODE) || BINARY_SEARCHES.has(searchMode)) return undefined;
  return indexedPosition(context, range, lookupValue, searchMode === -1 ? -1 : 1, "collation");
};

/** Match mode -1 or 1 over an unsorted list: an exact match at once, else the value nearest the
 *  lookup value on that side in XLOOKUP's order (numbers, texts, logicals, errors, blanks). */
function nearestMatchIndex(lookupValue: LookupCell, cells: readonly LookupCell[], side: -1 | 1, direction: 1 | -1): number {
  const order = direction === 1 ? cells.map((_, index) => index) : cells.map((_, index) => cells.length - 1 - index);
  const exact = order.find((index) => isSameLookupCell(cells[index] ?? null, lookupValue, "collation"));
  if (exact !== undefined) return exact;
  return order.reduce<number>((best, index) => {
    const candidate = best === -1 ? undefined : (cells[best] ?? null);
    return isNearerOnSide(cells[index] ?? null, lookupValue, candidate, side) ? index : best;
  }, -1);
}

/** Match mode 3: the first cell (the last, `direction` -1) whose text the lookup value, read as a
 *  case-sensitive regular expression, finds a match in; a number or logical by its text, a blank
 *  cell or an error never. An empty pattern matches the first cell searched; an invalid one is #VALUE!. */
function regexMatchIndex(lookupValue: CellValue, cells: readonly LookupCell[], direction: 1 | -1): number | SpreadsheetError {
  const source = toString(lookupValue);
  if (source === "") return cells.length === 0 ? -1 : direction === 1 ? 0 : cells.length - 1;
  const pattern = compiledPattern(source, false);
  if (!pattern) return VALUE_ERROR;
  const texts = cells.map((cell) => (cell === null || isSpreadsheetErrorValue(cell) ? null : toString(cell)));
  return firstMatchingText(texts, (text) => regexTest(text, pattern), direction);
}

/** The position XLOOKUP and XMATCH find: match mode 0 exact, 2 with wildcards, -1 exact or the next
 *  smaller, 1 exact or the next larger, 3 a regular expression; search mode 1 from the first, -1 from
 *  the last, 2 and -2 a binary search as Excel runs it, however the list is sorted. -1 for none. */
function xlookupMatchIndex(lookupValue: CellValue | null, cells: readonly LookupCell[], mode: number, search: number): number | SpreadsheetError {
  if (BINARY_SEARCHES.has(search)) return binarySearchIndex(cells, lookupValue, mode, search < 0);
  const direction = search === -1 ? -1 : 1;
  if (mode === REGEX_MODE) return lookupValue === null ? regexMatchIndex("", cells, direction) : regexMatchIndex(lookupValue, cells, direction);
  if (mode === -1 || mode === 1) return nearestMatchIndex(lookupValue, cells, mode, direction);
  return exactMatchIndex(lookupValue, cells, direction, "collation");
}

/** XLOOKUP's and XMATCH's position: from the index where it can answer, else by searching. */
const xPosition = (context: FunctionContext, range: string, lookupValue: LookupCell, modes: { mode: number; search: number }): number | SpreadsheetError =>
  indexedXlookup(context, range, lookupValue, modes.mode, modes.search) ??
  xlookupMatchIndex(lookupValue, lookupCells(context, range), modes.mode, modes.search);

/** An array argument's rows and columns: a range's, or the table a formula answers; one value is 1 by 1.
 *  A union of references has no one shape (null). */
function arrayShape(arg: string, context: FunctionContext): ArrayShape | null {
  if (isUnion(arg)) return null;
  const table = lookupTable(arg, context);
  if (!table) return { rows: 1, cols: 1 };
  const { startRow, endRow, startCol, endCol } = table.bounds;
  return { rows: endRow - startRow + 1, cols: endCol - startCol + 1 };
}

/** XLOOKUP's if_not_found, read only when nothing matches (`XLOOKUP(x,r,s,1/0)` finds x without the
 *  #DIV/0!); left out or written empty it is #N/A. */
const notFoundAnswer = (args: string[], context: FunctionContext): FormulaValue => {
  const written = args[3];
  return written === undefined || written.trim() === "" ? NA_ERROR : context.evaluateFormula(written);
};

/** The two modes at `matchAt` and `searchAt`, each defaulting as XLOOKUP and XMATCH default them. */
function writtenModes(args: string[], context: FunctionContext, matchAt: number, searchAt: number): { mode: number; search: number } | SpreadsheetError {
  const modeArg = args[matchAt];
  const searchArg = args[searchAt];
  const matchMode = modeArg === undefined ? 0 : numberArgument(modeArg, context);
  const searchMode = searchArg === undefined ? 1 : numberArgument(searchArg, context);
  return xmatchModes(matchMode, searchMode);
}

/** XLOOKUP's 0-based position in its lookup array, -1 for none, or the error it answers first. */
function xlookupSearch(args: string[], context: FunctionContext): number | SpreadsheetError {
  const lookupValue = blankKeepingLookupValue(context, requiredArg(context, args, 0));
  if (isSpreadsheetErrorValue(lookupValue)) return lookupValue;
  const lookupArrayRange = requiredArg(context, args, 1);
  const shapeError = xlookupShapeError(arrayShape(lookupArrayRange, context), arrayShape(requiredArg(context, args, 2), context));
  if (shapeError) return shapeError;
  const modes = writtenModes(args, context, 4, 5);
  return isSpreadsheetErrorValue(modes) ? modes : xPosition(context, lookupArrayRange, lookupValue, modes);
}

export const xlookupHandler: FunctionHandler = (args, context) => {
  const matchIdx = xlookupSearch(args, context);
  if (isSpreadsheetErrorValue(matchIdx)) return matchIdx;
  if (matchIdx === -1) return notFoundAnswer(args, context);
  return returnedAt(context, requiredArg(context, args, 1), requiredArg(context, args, 2), matchIdx);
};

/** The argument XLOOKUP answers with as written (chosenReading.ts): the reference of the cell or line it
 *  finds in a return array that is a reference, written or answered by a call (`IF(TRUE,B1:B3)`), whatever
 *  its lookup array is, as Excel answers one; or its if_not_found when nothing matches. Null for an array of
 *  lookup values (it answers element by element), a return array that is no reference, and any error the
 *  lookup answers or throws: the call is then evaluated as it always is. */
export const xlookupChosenArgument = (args: string[], context: FunctionContext): string | null => {
  const [lookupArg = "", , returnArray = ""] = args;
  if (args.length < XLOOKUP_ARGUMENTS.min || args.length > XLOOKUP_ARGUMENTS.max || answersTable(lookupArg.trim())) return null;
  // The call alone reads every branch of its return array, so one naming a missing sheet answers #REF! whatever it picks.
  if (writesMissingSheet(returnArray, context.sheetNames)) return null;
  const returnReference = referenceNamedBy(returnArray, context) ?? returnArray;
  const returnBounds = writesMissingSheet(returnReference, context.sheetNames) ? null : writtenBounds(returnReference);
  if (returnBounds === null) return null;
  const searched = searchedWith(args, context);
  return pickedOrNone(() => pickedArgument(searched, readingOnce(context), returnBounds));
};

/** `args` as XLOOKUP alone reads them, read from the text so nothing is calculated ahead: the lookup array's reference
 *  through brackets and IF or CHOOSE decided by a literal, and the empty cell a catcher around either answers
 *  (`IFNA(A4,0)` with A4 empty), which the evaluator hands on as that cell; the lookup value's empty cell likewise,
 *  beside an array searched as a reference. A blank compares as a cell or as written only with both read the same
 *  way, so an array newly read as its empty cell is read so only beside a lookup value that is a literal, a cell
 *  named through brackets and literal choices, or a catcher shown to answer an empty cell; beside any other both stay
 *  written. */
function searchedWith(args: string[], context: FunctionContext): string[] {
  const [value = "", array = ""] = args;
  const reference = readable(array, context) ? literallyChosenReference(array, takesArguments) : null;
  const blankArray = reference === null && readable(array, context) ? emptyCellOf(array, context) : null;
  const searchedArray = reference ?? blankArray ?? array;
  if (!isSoleReference(searchedArray)) return args;
  const blankValue = isSoleReference(value.trim()) || writesBracket(value) ? null : emptyCellOf(value, context);
  if (blankArray !== null && blankValue === null && !settlesAsWritten(value, context)) return args;
  return [blankValue ?? value, searchedArray, ...args.slice(2)];
}

/** Whether `arg` names no sheet the workbook lacks and no other workbook. */
const namesNoMissingSheet = (arg: string, context: FunctionContext): boolean => !writesMissingSheet(arg, context.sheetNames) && !writesBracket(arg);

/** Whether a lookup array may be read from its text: one writing an error value anywhere is searched as written too
 *  (a 3-D span over a missing sheet is read as `#REF!`). A lookup value's written error is only a catcher's fallback. */
const readable = (arg: string, context: FunctionContext): boolean => namesNoMissingSheet(arg, context) && firstWrittenError(arg) === undefined;

/** The empty cell `arg` names (`cellNamed`) on a sheet the workbook has, checked once, or null. */
function emptyCellOf(arg: string, context: FunctionContext): string | null {
  const cell = cellNamed(arg, takesArguments);
  const onSheet = cell !== null && !writesMissingSheet(cell, context.sheetNames);
  return onSheet && (context.isCellEmpty?.(cell) ?? false) ? cell : null;
}

/** Whether the lookup value `arg` reads alike written or handed on: a literal, or one cell named through brackets and
 *  literal choices. A catcher is not followed here: around a cell holding an error it answers its fallback. */
function settlesAsWritten(arg: string, context: FunctionContext): boolean {
  if (isWrittenLiteral(arg)) return true;
  const cell = namesNoMissingSheet(arg, context) ? literallyChosenReference(arg, takesArguments) : null;
  return cell !== null && !cell.includes(":") && !writesMissingSheet(cell, context.sheetNames);
}

const takesArguments = (name: string, count: number): boolean => {
  const definition = functionRegistry.get(name);
  return definition !== undefined && takesArgumentCount(definition, count);
};

/** `pick`, a formula error it throws answered as no pick: the whole call then answers that error, as it does alone. */
function pickedOrNone(pick: () => string | null): string | null {
  try {
    return pick();
  } catch (failure) {
    if (isFormulaError(failure)) return null;
    throw failure;
  }
}

/** What XLOOKUP picks once its return array is known to be a reference (`returnBounds`), read through `once`. */
function pickedArgument(args: string[], once: FunctionContext, returnBounds: RangeBounds): string | null {
  const lookupArray = args[1] ?? "";
  const matchIdx = xlookupSearch(args, once);
  const fallback = args[3]?.trim() ?? "";
  if (isSpreadsheetErrorValue(matchIdx) || (matchIdx === -1 && fallback === "") || calculatesToError(lookupArray, once)) return null;
  if (matchIdx === -1) return fallback;
  const lookupBounds = lookupTable(lookupArray, once)?.bounds;
  const found = lookupBounds === undefined ? null : lookedUpBounds(returnBounds, lookupDirection(lookupBounds), matchIdx);
  return found === null ? null : referenceText(found);
}

const XLOOKUP_ARGUMENTS = { min: 3, max: 6 };

/** Whether the lookup array `arg` is a calculation answering one error, which the whole call answers as its range
 *  place's error (computedRangeError) rather than a pick: no reference, or one naming that very error. Read as the
 *  search read it, so a reading kept by `readingOnce` is not calculated again. */
function calculatesToError(arg: string, context: FunctionContext): boolean {
  const inner = arg.trim();
  const lone = loneLookupValue(inner, context);
  // Only a lone error gets this far, so re-deciding a choice for the reference it names costs only the error path.
  return isSpreadsheetErrorValue(lone) && failsAsLookupArray(lone, referenceNamedBy(inner, context));
}

/** The one value a lookup array is, read as the search read its cells; a calculation whose cells the range reader
 *  drops (an error it answers) is calculated as a value. Undefined for an array of several cells, told from the shape
 *  the search read (`arrayShape`) before any cell is listed again. */
function loneLookupValue(arg: string, context: FunctionContext): LookupCell | FormulaValue | undefined {
  const shape = arrayShape(arg, context);
  if (shape === null || shape.rows !== 1 || shape.cols !== 1) return undefined;
  const cells = lookupCells(context, arg);
  if (cells.length === 0) return context.evaluateValue?.(arg);
  return cells.length === 1 ? cells[0] : undefined;
}

/** The bounds of an argument written as one reference (not a union), or null. */
function writtenBounds(arg: string): RangeBounds | null {
  const reference = arg.trim();
  return isSoleReference(reference) && !isUnion(reference) ? referenceBounds(reference) : null;
}

/** XLOOKUP's answer at the matched position: the matching row or column of a return range of several
 *  of both, else the return array's cell there (#N/A past its end). */
function returnedAt(context: FunctionContext, lookupArrayRange: string, returnArrayRange: string, matchIdx: number): FormulaValue {
  const returnTable = lookupTable(returnArrayRange, context);
  const lookupTableShape = lookupTable(lookupArrayRange, context);
  if (returnTable && lookupTableShape && isTwoDimensional(returnTable.bounds)) {
    return matchedLine(returnTable, isRowRange(lookupTableShape.bounds), matchIdx);
  }
  const returnArray = context.valueOnlyRange?.(returnArrayRange)?.values ?? rawRangeReader(context)(returnArrayRange);
  const answer = returnArray[matchIdx];
  if (answer === undefined) return NA_ERROR;
  return isBlankReturnedCell(context, returnArrayRange, matchIdx) ? BLANK_ELEMENT : answer;
}

/** Whether the return array holds a blank at `matchIdx`: a blank element of a call's table, or a blank cell
 *  of one row or column written as a reference. */
function isBlankReturnedCell(context: FunctionContext, returnArrayRange: string, matchIdx: number): boolean {
  if (answersTable(returnArrayRange)) return isBlankElement(context.getCalledTableKeepingBlanks?.(returnArrayRange).flat()[matchIdx]);
  const bounds = writtenBounds(returnArrayRange);
  if (bounds === null || isTwoDimensional(bounds)) return false;
  const found = lookedUpBounds(bounds, lookupDirection(bounds), matchIdx);
  return found !== null && context.isBlankReference?.(referenceText(found)) === true;
}

const isTwoDimensional = (bounds: RangeBounds): boolean => bounds.endRow !== bounds.startRow && bounds.endCol !== bounds.startCol;
const isRowRange = (bounds: RangeBounds): boolean => bounds.startRow === bounds.endRow && bounds.startCol !== bounds.endCol;

/** XLOOKUP's answer from a return range of several rows and columns: the matching row when the lookup
 *  ran down a column, the matching column when it ran along a row; #N/A past the range's end. */
function matchedLine(table: LookupTable, alongRow: boolean, matchIdx: number): FormulaValue {
  const { startRow, endRow, startCol, endCol } = table.bounds;
  if (alongRow) {
    const col = startCol + matchIdx;
    return col > endCol ? NA_ERROR : inclusiveRange(startRow, endRow).map((row) => [table.cellAt(row, col)]);
  }
  const row = startRow + matchIdx;
  return row > endRow ? NA_ERROR : [inclusiveRange(startCol, endCol).map((col) => table.cellAt(row, col))];
}

/** XMATCH(lookup, lookup_array, [match_mode], [search_mode]): the 1-based position XLOOKUP would
 *  take its answer from; a mode it does not have is #VALUE!. */
export const xmatchHandler: FunctionHandler = (args, called) => {
  const lookupValue = blankKeepingLookupValue(called, requiredArg(called, args, 0));
  if (isSpreadsheetErrorValue(lookupValue)) return lookupValue;
  const context = tableReadInPlace(args, called, 1);
  const modes = writtenModes(args, context, 2, 3);
  if (isSpreadsheetErrorValue(modes)) return modes;
  const index = xPosition(context, requiredArg(context, args, 1), lookupValue, modes);
  if (isSpreadsheetErrorValue(index)) return index;
  return index === -1 ? NA_ERROR : index + 1;
};
