/**
 * An expression over arrays (`A1:A3*2`, `{1,2}+B1:C1`): evaluated element by element, each operand
 * replaced by its element there.
 */

import { byElements, enterElements, leaveElements } from "./elementCalls";
import type { CellValue, FormulaValue } from "./types";
import { bracketedOperand } from "./numberOperand";
import { isCellArray, normalizedValue, scalarOf } from "./cellArray";
import { answerKeepingOneCell } from "./oneCellTables";
import { alignedIndex, combinedShape, parseArrayConstant, type ArrayOperand, type TableShape } from "./arrayExpression";
import { isAreaOnExcelGrid } from "./excelGrid";
import { parseRangeBounds } from "./formulaRefs";
import { indexToColumn } from "./parser";
import { isFormulaError, unknownError } from "./formulaError";
import { isSpreadsheetErrorValue, NA_ERROR, spreadsheetError, type SpreadsheetError } from "./spreadsheet-errors";
import { refusedTableAnswer } from "./hugeTableAnswer";
import { renderOperand } from "./expressionText";
import type { EvaluatorContext } from "./evaluatorContext";
import type { CellCoordinates } from "./cellCoordinates";
import { elementsAlikeOverBlanks, sharedElementKey, type ElementPiece } from "./blankAlikeElements";
import { BLANK_ELEMENT, BLANK_ELEMENT_CALL, isBlankElement } from "./blankElement";
import { noteDirectOperands, takeHandedOperands } from "./decidingOperands";
import { caughtOperands } from "./caughtArgument";
import { randomCallsMade } from "./randomCalls";
import { readsChoiceEndsItself } from "./liftedOnce";

/** An array operand as the element formulas see it: its shape, and what stands in its place in the
 *  formula for one element — the text written there, or the error that element is. */
interface OperandTable {
  shape: TableShape;
  elementAt: (row: number, col: number) => string | SpreadsheetError;
  /** An array in Excel even with one cell: a written constant, or a call answering one (oneCellTables.ts). */
  isArray?: boolean;
  /** Each element a reference to the range's cell there. */
  isRange?: boolean;
  /** A call operand's value, as calculated here. */
  value?: FormulaValue;
  /** A spread draw left in each element as written, read by each element that reads it. */
  unreadDraw?: boolean;
  /** Whether reading a call operand here took a draw. */
  drew?: boolean;
  /** The value at an element of a constant or a call's table. */
  valueAt?: (row: number, col: number) => CellValue;
}

/** A range's element is the reference to its cell (`A1:A3*2` → `A2*2`), so a blank cell, text and
 *  an error cell answer as a reference to that one cell does. */
function rangeTable(range: string): OperandTable {
  const bounds = parseRangeBounds(range);
  if (!bounds || !isAreaOnExcelGrid(bounds)) throw unknownError(`Invalid range: ${range}`);
  const [top, left] = [Math.min(bounds.startRow, bounds.endRow), Math.min(bounds.startCol, bounds.endCol)];
  const shape = { rows: Math.abs(bounds.endRow - bounds.startRow) + 1, columns: Math.abs(bounds.endCol - bounds.startCol) + 1 };
  return { shape, elementAt: (row, col) => `${bounds.sheetPrefix}${indexToColumn(left + col)}${top + row}`, isRange: true };
}

/** A call operand's value, its blank elements kept; read for its shape too when the whole formula's shape is asked for.
 *  A value its choice's decision calculated (decidingOperands.ts), `handed`, is taken in place of calculating it. */
function callValue(text: string, context: EvaluatorContext, handed?: FormulaValue): { value: FormulaValue; isArray: boolean } {
  const evaluateTable = context.evaluateTableKeepingBlanks ?? context.evaluateTable;
  if (context.keepsOneCellTable === true && evaluateTable) {
    const value = handed ?? evaluateTable(text);
    return { value: normalizedValue(value), isArray: isCellArray(value) };
  }
  const evaluate = context.evaluateKeepingBlanks ?? context.evaluateValue ?? context.evaluateFormula;
  return { value: normalizedValue(handed ?? evaluate(text)), isArray: false };
}

/** Whether one element's formula answers a reference to a blank cell (`XLOOKUP((2),D1:D3,E1:E3)` with E2
 *  blank): Excel keeps that element blank (blankElement.ts) rather than reading the cell as 0. */
export type BlankAnswer = (elementFormula: string) => boolean;

/** How an element that is an error stands in its place: as the element's answer, which an operator
 *  passes on (`{1,#N/A}*2`), or written out, for a function that may catch it (`IFERROR`). */
export type ErrorElements = "answer" | "written";

/** Values written in their element's place: text as a literal, a number or a logical value bracketed, a
 *  blank element as the call answering one. */
function valueTable(rows: CellValue[][], errors: ErrorElements): OperandTable {
  const shape = { rows: rows.length, columns: rows[0]?.length ?? 1 };
  const elementAt = (row: number, col: number): string | SpreadsheetError => {
    const value = rows[row]?.[col] ?? "";
    if (isSpreadsheetErrorValue(value)) return errors === "written" ? value.code : value;
    if (isBlankElement(value)) return BLANK_ELEMENT_CALL;
    return typeof value === "string" ? renderOperand(value) : bracketedOperand(value);
  };
  return { shape, elementAt, valueAt: (row, col) => rows[row]?.[col] ?? null };
}

/** An operand of a call taken element by element, with the value its choice's decision calculated for it, if any. */
type HandedOperand = ArrayOperand & { handed?: FormulaValue };

function operandTable({ kind, text, spreadDraw, handed }: HandedOperand, context: EvaluatorContext, errors: ErrorElements): OperandTable {
  if (kind === "range") return rangeTable(text);
  if (kind === "constant") {
    const rows = parseArrayConstant(text);
    if (!rows) throw unknownError(`Invalid array constant: ${text}`);
    return { ...valueTable(rows, errors), isArray: true };
  }
  const { value, isArray } = spreadDraw === true ? drawnValue(text, context) : callValue(text, context, handed);
  return { ...valueTable(isCellArray(value) ? value : [[value]], errors), isArray, value };
}

/** A drawing operand's one value, a table read as one value is (#VALUE!); its failure is its error, which every
 *  element then answers as it would its own. */
function drawnValue(text: string, context: EvaluatorContext): { value: FormulaValue; isArray: boolean } {
  try {
    return { value: scalarOf(callValue(text, context).value), isArray: false };
  } catch (failure) {
    if (isFormulaError(failure)) return { value: spreadsheetError(failure.display), isArray: false };
    throw failure;
  }
}

/** The formula with each operand replaced by its piece at one element, an error written as its code. */
const elementFormula = (formula: string, operands: ArrayOperand[], pieces: (string | SpreadsheetError)[]): string =>
  operands.reduceRight((text, { start, end }, index) => {
    const piece = pieces[index] ?? "";
    return text.slice(0, start) + (typeof piece === "string" ? piece : piece.code) + text.slice(end);
  }, formula);

/** One element of an expression over arrays: the formula with each operand replaced by its element
 *  there, evaluated as any formula is. An element that is an error is written in its place, so the
 *  formula answers it as it answers any error there: an error to its left still comes first
 *  (`1/0+LET(x,1,NA())` is #DIV/0!). A failure is that element's error; the others still answer. */
function evaluateElement(
  formula: string,
  operands: ArrayOperand[],
  pieces: (string | SpreadsheetError)[],
  context: EvaluatorContext,
  answersBlank?: BlankAnswer,
): CellValue {
  const written = elementFormula(formula, operands, pieces);
  if (answersBlank?.(written) === true) return BLANK_ELEMENT;
  try {
    return elementValue(written, context);
  } catch (failure) {
    if (isFormulaError(failure)) return spreadsheetError(failure.display);
    throw failure;
  }
}

/** One element's answer, a blank element it passes on kept (`IFERROR(SORT(A1:A3),1)`), except in the cell's
 *  own formula, which shows it as 0. A table, from a function that spills (`REGEXEXTRACT(A1:A2,"[a-z]",1)`), is
 *  its first cell, as Excel answers TEXTSPLIT over a range with each text's first piece. */
function elementValue(formula: string, context: EvaluatorContext): CellValue {
  const evaluate = elementEvaluation(context);
  if (!evaluate) return context.evaluateFormula(formula);
  return firstCell(evaluate(formula));
}

/** How an element's formula is evaluated: as the cell's formula, where one element stands for it, else keeping blanks. */
const elementEvaluation = (context: EvaluatorContext): ((formula: string) => FormulaValue) | undefined =>
  context.rootEvaluation ?? context.evaluateKeepingBlanks ?? context.evaluateValue;

/** An element's value as its formula answered it, a table as its first cell. */
function firstCell(answered: FormulaValue): CellValue {
  const value = normalizedValue(answered);
  return isCellArray(value) ? (value[0]?.[0] ?? "") : value;
}

const liftsMade = new WeakSet<object>();

/** Whether `value` is a lift made here, told without reading the prototype of a value a host handed back. */
export const isOneElementLift = (value: FormulaValue | OneElementLift): value is OneElementLift =>
  typeof value === "object" && value !== null && liftsMade.has(value);

/** A call lifted over one-cell operands, its one element's formula left for the reading that met the call to evaluate,
 *  so a chain of cells each lifting one holds the element's evaluation per cell but not the frames of a table's lift. */
export class OneElementLift {
  constructor(
    private readonly written: string,
    private readonly tables: OperandTable[],
    private readonly context: EvaluatorContext,
    private readonly cell: CellCoordinates | undefined,
  ) {
    liftsMade.add(this);
  }

  /** The call's answer: the element's formula evaluated as `evaluateElement` runs it inside `byElements`, a formula error
   *  its answer. */
  answer(): FormulaValue {
    enterElements(this.cell);
    try {
      const element: CellValue[] = [];
      try {
        const evaluate = elementEvaluation(this.context);
        element.push(evaluate ? firstCell(evaluate(this.written)) : this.context.evaluateFormula(this.written));
      } catch (failure) {
        if (!isFormulaError(failure)) throw failure;
        element.push(spreadsheetError(failure.display));
      }
      return answerKeepingOneCell([element], keepsOneCell(this.tables, this.context));
    } finally {
      leaveElements(this.cell);
    }
  }
}

/** The answer over one-cell `tables`, refused or blank as `evaluateOverTables` answers it, else its element left to be
 *  evaluated where the call was met. */
function oneElementAnswer(
  call: string,
  operands: ArrayOperand[],
  tables: OperandTable[],
  context: EvaluatorContext,
  answersBlank?: BlankAnswer,
): FormulaValue | OneElementLift {
  const ranges = operands.flatMap(({ kind, text }) => (kind === "range" ? [text] : []));
  const shape: TableShape = { rows: 1, columns: 1 };
  const evaluateAt = (row: number, col: number): CellValue => evaluateElement(call, operands, piecesAt(tables, row, col), context, answersBlank);
  const cell = context.currentCell;
  return byElements(cell, () => {
    const refusal = refusedTableAnswer(shape, ranges, () => evaluateAt(0, 0), context);
    if (refusal !== null) return refusal;
    // The sheet's refusal check is handed the shape it may reshape, as `evaluateOverTables` hands it; read without a getter.
    if (!holdsOne(shape, "rows") || !holdsOne(shape, "columns")) return tableAnswer(shape, call, operands, tables, context, evaluateAt);
    const written = elementFormula(call, operands, piecesAt(tables, 0, 0));
    if (answersBlank?.(written) === true) return answerKeepingOneCell([[BLANK_ELEMENT]], keepsOneCell(tables, context));
    return new OneElementLift(written, tables, context, cell);
  });
}

/** Whether the range's cell at each of its places is blank past the sheet; null when that cannot be
 *  asked of the range. */
function blankPlaces(range: string, context: EvaluatorContext): ((row: number, col: number) => boolean) | null {
  try {
    return context.blankPastSheet?.(range) ?? null;
  } catch (failure) {
    if (isFormulaError(failure)) return null;
    throw failure;
  }
}

/** How each operand's piece stands at one element: a range's cell blank past the sheet or kept, or
 *  the piece written there. */
function elementPieces(tables: OperandTable[], blanks: (((row: number, col: number) => boolean) | null)[], row: number, col: number): ElementPiece[] {
  return tables.map((table, index) => {
    const [tableRow, tableCol] = [alignedIndex(table.shape.rows, row), alignedIndex(table.shape.columns, col)];
    const blankAt = blanks[index];
    if (table.isRange !== true || tableRow < 0 || tableCol < 0) return { written: pieceAt(table, row, col) };
    return blankAt?.(tableRow, tableCol) === true ? { blank: true } : { kept: true };
  });
}

/** Below this many elements, evaluating each costs little and every element is evaluated on its own. */
const SHARED_ELEMENTS_FROM = 4096;

/**
 * The elements of a large expression over arrays, each element evaluated once for every element whose
 * pieces are the same once a range's cell blank past the sheet counts as any other such cell
 * (blankAlikeElements.ts); an element holding a range's cell inside the sheet is evaluated on its own.
 * Null when the table is small or the expression may tell one blank cell from another.
 */
function sharedElements(
  formula: string,
  operands: ArrayOperand[],
  tables: OperandTable[],
  context: EvaluatorContext,
  evaluateAt: (row: number, col: number) => CellValue,
): ((row: number, col: number) => CellValue) | null {
  const { rows, columns } = combinedShape(tables.map((table) => table.shape));
  const drawsPerElement = tables.some(({ unreadDraw }) => unreadDraw === true);
  if (rows * columns < SHARED_ELEMENTS_FROM || drawsPerElement || !elementsAlikeOverBlanks(formula, operands)) return null;
  const blanksOnce: { blanks?: (((row: number, col: number) => boolean) | null)[] } = {};
  const keyAt = (row: number, col: number): string | null => {
    blanksOnce.blanks ??= operands.map(({ kind, text }) => (kind === "range" ? blankPlaces(text, context) : null));
    return sharedElementKey(elementPieces(tables, blanksOnce.blanks, row, col));
  };
  return evaluatedOncePerKey(keyAt, evaluateAt);
}

/** Each element evaluated once per key, the first with that key evaluated for all; an element with no key on its own. */
function evaluatedOncePerKey(
  keyAt: (row: number, col: number) => string | null,
  evaluateAt: (row: number, col: number) => CellValue,
): (row: number, col: number) => CellValue {
  const shared = new Map<string, CellValue>();
  return (row, col) => {
    const key = keyAt(row, col);
    if (key === null) return evaluateAt(row, col);
    const known = shared.get(key);
    if (known !== undefined) return known;
    const value = evaluateAt(row, col);
    shared.set(key, value);
    return value;
  };
}

const pieceAt = (table: OperandTable, row: number, col: number): string | SpreadsheetError => {
  const [tableRow, tableCol] = [alignedIndex(table.shape.rows, row), alignedIndex(table.shape.columns, col)];
  return tableRow < 0 || tableCol < 0 ? NA_ERROR : table.elementAt(tableRow, tableCol);
};

const piecesAt = (tables: OperandTable[], row: number, col: number): (string | SpreadsheetError)[] => tables.map((table) => pieceAt(table, row, col));

/** An expression over arrays, as a table: the largest height and width among its operands, a single
 *  row or column repeated along the other, and #N/A past the end of a shorter operand (Excel). */
export function evaluateOverArrays(formula: string, operands: ArrayOperand[], context: EvaluatorContext, errors: ErrorElements = "answer"): FormulaValue {
  const tables = tablesInWrittenOrder(operands, context, errors);
  noteDirectOperands(formula, operands, valuesOf(tables), context.currentCell);
  return evaluateOverTables(formula, operands, tables, context);
}

/** Each operand's table, read in written order, a spread draw at its own place as the same draws bound by LET are. */
const tablesInWrittenOrder = (operands: ArrayOperand[], context: EvaluatorContext, errors: ErrorElements): OperandTable[] =>
  operands.map((operand) => operandTable(operand, context, errors));

/** Each call operand's value as its call answered it: a one-cell array as that table, so it is handed back as one. */
const valuesOf = (tables: readonly OperandTable[]): (FormulaValue | undefined)[] =>
  tables.map(({ value, isArray }) => (isArray === true && value !== undefined && !isCellArray(value) ? [[value]] : value));

/** How a call operand was read here: whether it took a draw, and the failure it threw, if it failed. */
export interface OperandRead {
  drew: boolean;
  failure?: unknown;
  /** Where every operand read one cell: the value as its call answered it, a one-cell array kept as one (`valuesOf`),
   *  the operand's place among the call's operands, and whether a decision handed the value rather than it being read. */
  oneCell?: { shaped: FormulaValue | undefined; place: number; handed: boolean };
}

/** Where a call operand's value calculated here is handed, by the operand's text, for the call's own reading; a failed
 *  reading hands its error, with the failure itself in `read`. */
export type KeepOperand = (text: string, value: FormulaValue, afterFailure?: boolean, read?: OperandRead) => void;

/** A call to a function that takes one value in each argument, evaluated element by element over the
 *  arrays in its arguments. A range always counts, one cell included (`A1:A1` is `A1`). Null when
 *  there is no range and every other array is a single value (a call such as `INDEX` that may answer
 *  a table but answered one cell), or one fails to evaluate: the call then reads its arguments as it
 *  always has, catching what it catches, each call operand's value first handed to `keep`; only its one
 *  element answering a blank cell is a blank element. */
export function evaluateCallOverArrays(
  call: string,
  operands: ArrayOperand[],
  context: EvaluatorContext,
  errors: ErrorElements,
  answersBlank?: BlankAnswer,
  keep?: KeepOperand,
): FormulaValue | OneElementLift | null {
  if (readsChoiceEndsItself(call, operands, context)) return null;
  const handed = eitherHanded(takeHandedOperands(context.currentCell, call, operands), caughtOperands(context.currentCell, call, operands));
  const tables = tablesOrNull(withHanded(operands, handed), context, errors, keep);
  if (tables === null) return null;
  noteDirectOperands(call, operands, valuesOf(tables), context.currentCell);
  const hasRange = operands.some(({ kind }) => kind === "range");
  const isSingle = tables.every(({ shape }) => shape.rows === 1 && shape.columns === 1);
  if (hasRange || !isSingle || keepsOneCell(tables, context))
    return isSingle ? oneElementAnswer(call, operands, tables, context, answersBlank) : evaluateOverTables(call, operands, tables, context, answersBlank);
  if (answersBlank?.(elementFormula(call, operands, piecesAt(tables, 0, 0))) === true) return BLANK_ELEMENT;
  if (keep !== undefined) keepEachOneCell(operands, tables, handed, keep);
  return null;
}

/** Each call operand's one-cell value handed to `keep`, with how it was read. */
function keepEachOneCell(operands: ArrayOperand[], tables: OperandTable[], handed: readonly (FormulaValue | undefined)[] | undefined, keep: KeepOperand): void {
  const shaped = valuesOf(tables);
  operands.forEach(({ kind, text }, place) => {
    const value = tables[place]?.value;
    const oneCell = { shaped: shaped[place], place, handed: handed?.[place] !== undefined };
    if (kind === "call" && value !== undefined) keep(text, value, false, { drew: tables[place]?.drew === true, oneCell });
  });
}

/** Whether a one-cell answer over `tables` stays a table: its shape is asked for and an operand is an array. */
const keepsOneCell = (tables: OperandTable[], context: EvaluatorContext): boolean =>
  context.keepsOneCellTable === true && tables.some(({ isArray }) => isArray === true);

/** Per operand, what a choice's decision handed it, else what a catcher's decision kept for it. */
function eitherHanded(
  byChoice: readonly (FormulaValue | undefined)[] | undefined,
  byCatcher: readonly (FormulaValue | undefined)[] | undefined,
): (FormulaValue | undefined)[] | undefined {
  if (byChoice === undefined || byCatcher === undefined) return byChoice?.slice() ?? byCatcher?.slice();
  return byChoice.map((handed, index) => (handed !== undefined ? handed : byCatcher[index]));
}

/** `operands`, each with the value handed to it, where any is. */
const withHanded = (operands: ArrayOperand[], handed: readonly (FormulaValue | undefined)[] | undefined): HandedOperand[] =>
  handed === undefined ? operands : operands.map((operand, index) => ({ ...operand, handed: handed[index] }));

/** A call operand's table, read after the operands written before it (`before`). A spread draw is drawn here only where
 *  every element certainly reads it: each holds a number in every operand before it, so no element stops at one of
 *  them first. Otherwise it is left in each element as written, read by the elements that read it, as before. */
function calledOperandTable(operand: HandedOperand, context: EvaluatorContext, errors: ErrorElements, before: readonly OperandTable[]): OperandTable {
  const unread = operand.spreadDraw === true && !holdsNumbersEverywhere(before, context);
  return unread ? { shape: { rows: 1, columns: 1 }, elementAt: () => operand.text, unreadDraw: true } : operandTable(operand, context, errors);
}

/** Whether every element over `tables` holds a number in each, a range's cell read for it; a table of
 *  SHARED_ELEMENTS_FROM elements or more is not looked through, so a huge one is not visited before its spill is refused. */
function holdsNumbersEverywhere(tables: readonly OperandTable[], context: EvaluatorContext): boolean {
  const shape = combinedShape(tables.map((table) => table.shape));
  if (shape.rows * shape.columns >= SHARED_ELEMENTS_FROM) return false;
  const numbersAt = (row: number, col: number): boolean => tables.every((table) => isNumberAt(table, row, col, context));
  const indices = (length: number): number[] => Array.from({ length }, (_, index) => index);
  return indices(shape.rows).every((row) => indices(shape.columns).every((col) => numbersAt(row, col)));
}

/** Whether `table` holds a number at an element of the shape it is aligned in. */
function isNumberAt(table: OperandTable, row: number, col: number, context: EvaluatorContext): boolean {
  const [tableRow, tableCol] = [alignedIndex(table.shape.rows, row), alignedIndex(table.shape.columns, col)];
  if (tableRow < 0 || tableCol < 0) return false;
  const element = table.elementAt(tableRow, tableCol);
  const value = table.isRange === true && typeof element === "string" ? cellValue(element, context) : table.valueAt?.(tableRow, tableCol);
  return typeof value === "number" && Number.isFinite(value);
}

/** The value of the cell `reference` names; null where reading it fails. */
function cellValue(reference: string, context: EvaluatorContext): FormulaValue | null {
  try {
    return context.evaluateValue?.(reference) ?? null;
  } catch (failure) {
    if (isFormulaError(failure)) return null;
    throw failure;
  }
}

function tablesOrNull(operands: HandedOperand[], context: EvaluatorContext, errors: ErrorElements, keep?: KeepOperand): OperandTable[] | null {
  const read: OperandTable[] = [];
  try {
    operands.forEach((operand) => read.push(failureHandedTo(keep, operand, context, () => calledOperandTable(operand, context, errors, read))));
    return read;
  } catch (failure) {
    if (!isFormulaError(failure)) throw failure;
    // The call reads its operands again on its own: one already read keeps the value it had, as a LET would bind it.
    read.forEach((table, index) => keepCall(keep, operands[index], table));
    return null;
  }
}

/** A call operand's value handed to `keep`, which decides whether it may stand for the call's own reading. */
function keepCall(keep: KeepOperand | undefined, operand: ArrayOperand | undefined, { value, drew }: OperandTable): void {
  if (operand?.kind === "call" && value !== undefined) keep?.(operand.text, value, true, { drew: drew === true });
}

/** `read`, noting whether it took a draw; a call operand's formula error handed to `keep` as the value it fails with
 *  before it is thrown on. */
function failureHandedTo(keep: KeepOperand | undefined, { kind, text }: ArrayOperand, context: EvaluatorContext, read: () => OperandTable): OperandTable {
  const drawsBefore = randomCallsMade(context.currentCell);
  const drew = (): boolean => randomCallsMade(context.currentCell) !== drawsBefore;
  try {
    return { ...read(), drew: drew() };
  } catch (failure) {
    if (kind === "call" && isFormulaError(failure)) keep?.(text, spreadsheetError(failure.display), false, { drew: drew(), failure });
    throw failure;
  }
}

function evaluateOverTables(
  formula: string,
  operands: ArrayOperand[],
  tables: OperandTable[],
  context: EvaluatorContext,
  answersBlank?: BlankAnswer,
): FormulaValue {
  const shape = combinedShape(tables.map((table) => table.shape));
  const evaluateAt = (row: number, col: number): CellValue => evaluateElement(formula, operands, piecesAt(tables, row, col), context, answersBlank);
  const ranges = operands.flatMap(({ kind, text }) => (kind === "range" ? [text] : []));
  return byElements(context.currentCell, () => {
    const refusal = refusedTableAnswer(shape, ranges, () => evaluateAt(0, 0), context);
    if (refusal !== null) return refusal;
    const elementAt = sharedElements(formula, operands, tables, context, evaluateAt) ?? evaluateAt;
    const table = Array.from({ length: shape.rows }, (_, row) => Array.from({ length: shape.columns }, (_cell, col) => elementAt(row, col)));
    return answerKeepingOneCell(table, keepsOneCell(tables, context));
  });
}

/** Whether `side` of the shape is still a plain 1, told without calling a getter the refusal check may have put there. */
const holdsOne = (shape: TableShape, side: keyof TableShape): boolean => Object.getOwnPropertyDescriptor(shape, side)?.value === 1;

/** The table of `shape` each element of which `evaluateAt` answers, as `evaluateOverTables` builds it in its own frame. */
function tableAnswer(
  shape: TableShape,
  formula: string,
  operands: ArrayOperand[],
  tables: OperandTable[],
  context: EvaluatorContext,
  evaluateAt: (row: number, col: number) => CellValue,
): FormulaValue {
  const elementAt = sharedElements(formula, operands, tables, context, evaluateAt) ?? evaluateAt;
  const table = Array.from({ length: shape.rows }, (_, row) => Array.from({ length: shape.columns }, (_cell, col) => elementAt(row, col)));
  return answerKeepingOneCell(table, keepsOneCell(tables, context));
}
