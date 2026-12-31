/**
 * Spreadsheet Function Registry
 *
 * This module provides a registry system for spreadsheet functions,
 * allowing modular organization and easy extension of formula capabilities.
 */

import { emptyArgumentsAsRead } from "./emptyArgumentRefusal";
import type { DateOrder } from "./timeText";

import { FUNCTION_NAME_SOURCE } from "./functionName";
import { emptyListReading } from "./emptyListArgument";
import { flagOf } from "./logicalValues";
import type { CellValue, FormulaValue, RowHiding } from "./types";
import { parseNumericString, toScalarNumber } from "./numericCoercion";
import type { CellCoordinates } from "./cellCoordinates";
import type { ValueOnlyRange } from "./valueOnlyRange";
import type { CriteriaCells, GridCells, SparseGrid } from "./sparseCells";
import type { ReadArea } from "./spillProbe";
import type { PivotFound } from "./pivotLookup";
import { isSpreadsheetErrorValue, SPREADSHEET_ERRORS, type SpreadsheetError } from "./spreadsheet-errors";
import { formulaTokens } from "./formulaTokens";
import { isRangeWithNonReference } from "./rangeOperands";
import { propagatedError } from "./formulaError";
import { isSoleReference } from "./spillCandidate";
import { argumentArrayOperands, argumentHolding, arrayOperands, type ArrayOperand, type CallNames } from "./arrayExpression";
import type { ErrorElements } from "./arrayEvaluation";
import type { TableShape } from "./arrayExpression";
import { parseFunctionArgs } from "./expressionText";
import { stripOuterParens } from "./outerParens";
import { parseRangeBounds } from "./formulaRefs";
import { generalNumberText } from "./generalNumberText";
import { scalarOf } from "./cellArray";
import { blankElementRead } from "./blankElement";
import { switchCases } from "./functions/choose-math";
import { isElementwise } from "./elementwiseFunctions";
import { EMPTY_ARGUMENT_NUMBER, isWrittenEmpty, numberWritten } from "./emptyArgumentNumber";
import { isLastPlaceRequired } from "./requiredPlace";
import type { SparklineChart } from "./functions/sparklineChart";
import type { EvaluatorContext } from "./evaluatorContext";
import { isOneValueHold } from "./oneValueHolds";
export type { CellValue };
type CellGetter = (ref: string) => CellValue;
export type RangeGetter = (range: string) => CellValue[];
type RawRangeGetter = (range: string) => CellValue[];

export interface FunctionContext {
  /** The registry name the formula invoked, so a handler can report a failure
   *  the way the evaluator names it. */
  functionName: string;
  getCellValue: CellGetter;
  getRangeValues: RangeGetter;
  getRangeValuesRaw?: RawRangeGetter | undefined;
  getRangeValuesKeepingBlanks?: RawRangeGetter | undefined;
  /** A range's cells that are not blank, in reading order, read as `getRangeValuesKeepingBlanks` reads them. */
  getFilledRangeValues?: RawRangeGetter | undefined;
  /** The blank-keeping read with the positions holding a formula's empty text, which it gives as "" too:
   *  what a criteria range is read with. */
  getCriteriaRangeCells?: ((range: string) => CriteriaCells) | undefined;
  /** A reference reaching past the sheet, its blank cells there left out (see sparseCells.ts); null
   *  for any other argument, which `getRangeValuesKeepingBlanks` reads. */
  getSparseRangeValues?: ((range: string) => SparseGrid | null) | undefined;
  /** An expression over tall ranges past the sheet answered row by row, as a sparse read whose unkept
   *  places hold its columns' fillers (rowLocalExpression.ts); null for any other expression. */
  getRowLocalExpression?: ((expression: string) => SparseGrid | null) | undefined;
  /** How many cells of a range hold something, a formula's "" included (COUNTA). */
  countFilledCells?: ((range: string) => number) | undefined;
  /** An argument's value, a calculation that fails answered as its error value. */
  evaluateFormula: (formula: string) => CellValue;
  /** An argument's value, a calculation that fails thrown: for a reader whose function answers that failure itself. */
  evaluateOrFail?: ((formula: string) => CellValue) | undefined;
  /** An argument's value, a table included where `evaluateFormula` stands it for one value. */
  evaluateValue?: ((formula: string) => FormulaValue) | undefined;
  /** An argument's value as `evaluateValue` reads it, an array's blank elements kept (blankElement.ts):
   *  only for a reader that tells a blank element from a 0. */
  evaluateKeepingBlanks?: ((formula: string) => FormulaValue) | undefined;
  /** The table a call answers as `getRangeGrid` reads it, its blank elements kept (one value as a 1×1 table). */
  getCalledTableKeepingBlanks?: ((call: string) => CellValue[][]) | undefined;
  /** The table the evaluator read ahead and kept for an argument, blank elements kept; undefined where it kept none. */
  keptTableOf?: ((arg: string) => CellValue[][] | undefined) | undefined;
  /** The table the evaluator read for an argument at a range place, for its error, kept or not; undefined where it read none. */
  readAheadTableOf?: ((arg: string) => CellValue[][] | undefined) | undefined;
  /** The table the evaluator read once for an argument at a range place, for its error, where that reading drew nothing,
   *  its text reads again alike (rereadValueText.ts: numbers, operators and a few calls, no reference or text) and only
   *  the call's first argument writes it alike besides, so reading the argument again answers it; undefined elsewhere. */
  undrawnReadAheadTableOf?: ((arg: string) => CellValue[][] | undefined) | undefined;
  /** A range's numbers as `getRangeValues` reads them, or a call's table's numbers with its blank elements
   *  left out rather than read as 0 (COUNT). */
  getRangeNumbersKeepingBlanks?: ((range: string) => CellValue[]) | undefined;
  /** An argument's value as `evaluateValue` reads it, except that a one-cell array stays a table
   *  (`TYPE(SEQUENCE(1))` is 64, as Excel answers). */
  evaluateTable?: ((formula: string) => FormulaValue) | undefined;
  /** An argument's value as `evaluateTable` reads it, an array's blank elements kept. */
  evaluateTableKeepingBlanks?: ((formula: string) => FormulaValue) | undefined;
  /** A reference's cells row by row, a blank one as "", or the table a call answers. */
  getRangeGrid?: ((range: string) => CellValue[][]) | undefined;
  /** `getRangeGrid`, with the positions where a reference holds a formula's empty text, from one read. */
  getRangeGridCells?: ((range: string) => GridCells) | undefined;
  /** A reference whose every cell holds a stored text or number (no formula, no blank), read as
   *  `getRangeValuesRaw` reads it, with an index for exact matches; null for any other argument.
   *  Nothing in a calculation changes such cells, so the reading is made once. */
  valueOnlyRange?: ((range: string) => ValueOnlyRange | null) | undefined;
  /** Whether a referenced cell holds nothing; a formula cell never does (TRIMRANGE). */
  isCellEmpty?: ((ref: string) => boolean) | undefined;
  /** Whether an argument is nothing but a reference to a blank cell, which evaluating reads as 0. */
  isBlankReference?: ((arg: string) => boolean) | undefined;
  /** A call's arguments as the evaluator hands them to its handler (answeredReferences.ts `pickedArguments`, as `callArgumentsAsReferences` hands the call). */
  argumentsAsHanded?: ((name: string, args: string[]) => string[]) | undefined;
  /** The argument at `place` of a picking call written with `args`, a place the call reads only when needed, as the
   *  evaluator hands it once the pick reads it (answeredReferences.ts `pickedWhenNeeded`). */
  pickedArgumentWhenNeeded?: ((name: string, args: string[], place: number) => string) | undefined;
  /** The handler's argument at `place`, given as `given`, as the evaluator hands it once the call reads it where the call
   *  reads that place only when needed (answeredReferences.ts `calledWhenNeeded`); `given` for any other place. */
  calledArgumentWhenNeeded?: ((place: number, given: string) => string) | undefined;
  /** Read an ambiguous `01/02/2020` as day-first, as the sheet's own dates are. */
  preferDDMMYYYY?: boolean | undefined;
  /** Read formula date text month first, as en-US Excel does (timeText.ts `DateOrderFlags`). */
  monthFirstDates?: boolean | undefined;
  /** Whether this call is the cell's whole formula as written: no caller in the cell reads what it answers. */
  isCellFormula?: boolean | undefined;
  /** The evaluator's context the call is read in, whose names and sheet extents a held reference resolves with. */
  evaluatorContext?: EvaluatorContext | undefined;
  /** Set where the evaluator calls a function that reads a chosen range chain as the range it bounds
   *  (chosenRangeChainReaders.ts); a context a function hands on to another keeps the caller's. */
  readsChosenRangeChains?: boolean | undefined;
  /** The cell whose formula is being calculated, 0-based; absent outside a sheet (`ROW()`). */
  currentCell?: CellCoordinates | undefined;
  /** The name of the sheet that cell is on. */
  currentSheet?: string | undefined;
  /** The formula a referenced cell holds, as written (with its `=`), or null for a value or a blank. */
  cellFormula?: ((ref: string) => string | null) | undefined;
  /** The formula whose answer a referenced cell shows: its own, or for a cell a table spilled into on the
   *  formula's sheet, its anchor's; null for a value or a blank (SUBTOTAL's nested totals). */
  answeringFormula?: ((ref: string) => string | null) | undefined;
  /** The number format a referenced cell is written with, or null for none (CELL). */
  cellFormat?: ((ref: string) => string | null) | undefined;
  /** The format a number shows in at a referenced cell, as the display pass decides it, or null for none (TO_TEXT). */
  shownFormatAt?: ((ref: string, value: number) => string | null) | undefined;
  /** The workbook's sheets, in order (SHEET, SHEETS). */
  sheetNames?: readonly string[] | undefined;
  /** The area the formula at a one-cell reference answered into, calculated first: its own cell, or the
   *  cells its table spilled into; null for a value, a blank, or a table that could not spill (ANCHORARRAY). */
  spillAreaOf?: ((ref: string) => ReadArea | null) | undefined;
  /** How the row of the cell a reference names is hidden on its sheet (hiddenRows.ts). */
  rowHiding?: ((ref: string) => RowHiding) | undefined;
  /** The pivot table whose drawn area holds the one cell a reference names, or null (GETPIVOTDATA). */
  pivotTableAt?: ((ref: string) => PivotFound | null) | undefined;
  /** Hand the calculation a chart to draw in the formula's cell (SPARKLINE). */
  drawSparkline?: ((chart: SparklineChart) => void) | undefined;
  /** Attach a preferred number format to the formula's cell, shown where the cell has none of its own; null removes it (FORMATNUMBER). */
  attachFormat?: ((format: string | null) => void) | undefined;
  /** Only for a call that is the cell's whole formula, of a function that `asksSpillRoom`: whether a
   *  table of this shape cannot spill from the cell, asked before building it (spillRefusal.ts). When
   *  it cannot, the cell answers #SPILL! whatever the call answers. */
  refusesTable?: ((shape: TableShape) => boolean) | undefined;
}

/** The too-few-arguments error, raised by the evaluator from the registry's
 *  `minArgs` before any handler runs — and by `requiredArg` for the argument a
 *  handler actually reads, so both report one wording. */
export const tooFewArgumentsError = (funcName: string, minArgs: number): Error =>
  new Error(`${funcName} requires at least ${minArgs} argument${minArgs !== 1 ? "s" : ""}`);

/** The argument at `index`, which the caller has already established is there —
 *  the registry's `minArgs` for a mandatory argument, an `args.length` branch for
 *  an optional one. An absent one means that guarantee is wrong, so it raises the
 *  arity error the guarantee should have raised. Never a default value: a
 *  substituted 0 or "" computes a plausible wrong answer, which is worse than
 *  the error the formula deserves. */
export const requiredArg = (context: FunctionContext, args: string[], index: number): string => {
  const arg = args[index];
  if (arg === undefined) throw tooFewArgumentsError(context.functionName, index + 1);
  return arg;
};

/** The argument at `index` read as a number, or the error it evaluates to (`#VALUE!` for text that is
 *  no number); one written empty is 0, as Excel reads it in a number place. */
export const numberArgumentAt = (context: FunctionContext, args: string[], index: number): number | SpreadsheetError =>
  numberWritten(requiredArg(context, args, index), (arg) => toScalarNumber(context.evaluateFormula(arg), context));

/** The argument `arg` read as numberArgumentAt reads it, from `value`, what it was already calculated to. */
export const numberFromCalculated = (arg: string, value: CellValue, context: FunctionContext): number | SpreadsheetError =>
  numberWritten(arg, () => toScalarNumber(value, context));

/** What an argument a function hands back as its answer is: one written empty is 0, as Excel
 *  answers `=IF(FALSE,1,)` or `=CHOOSE(1,,2)`; anything else is evaluated. */
export const answerArgument = (context: FunctionContext, arg: string): FormulaValue => (arg.trim() === "" ? 0 : context.evaluateFormula(arg));

/** An argument answered whole, a table included (IF, IFERROR and IFNA answer a chosen table as it
 *  is, where `evaluateFormula` reads a table as one value); empty, it is 0. */
export const answerArgumentWhole = (context: FunctionContext, arg: string): FormulaValue =>
  arg.trim() === "" ? 0 : (context.evaluateKeepingBlanks ?? context.evaluateValue ?? context.evaluateFormula)(arg);

/** The range reader that keeps every cell, for functions whose answer depends on
 *  a range's POSITIONS rather than its numbers.
 *
 *  `getRangeValues` drops non-numeric cells, which silently renumbers the rows
 *  underneath: a criteria/value pair read that way falls out of alignment and
 *  aggregates a different row, and an index returned from it points at the wrong
 *  one. SUMIF/AVERAGEIF were moved here in #2358; MATCH/XLOOKUP in #2765.
 *
 *  Falls back to the numeric reader because `getRangeValuesRaw` is optional on
 *  `FunctionContext` — a host that predates it keeps its old behaviour rather
 *  than throwing. */
export const rawRangeReader = (context: FunctionContext): RangeGetter => context.getRangeValuesRaw ?? context.getRangeValues;

/** The positional reader with a blank cell read as "" rather than 0, for the functions that
 *  must tell a blank from a stored 0: a criteria (`"<2"` does not match a blank), a pairing
 *  (CORREL drops a row with a blank side), COUNTA. Lookups keep `rawRangeReader`, where a
 *  blank reads as 0 the way Excel's INDEX returns it. */
export const blankAwareRangeReader = (context: FunctionContext): RangeGetter => context.getRangeValuesKeepingBlanks ?? rawRangeReader(context);

export type FunctionHandler = (args: string[], context: FunctionContext) => FormulaValue;

export interface FunctionDefinition {
  name: string;
  handler: FunctionHandler;
  minArgs?: number;
  maxArgs?: number;
  description?: string;
  examples?: string[];
  category?: string;
  /** May answer a table, which spills from the formula's cell when the call is the whole formula.
   *  Only such a function's result spills; any other answering a table is #VALUE!. */
  spills?: boolean;
  /** Written by the engine itself, never by a formula's author: left out of the documented list. */
  internal?: boolean;
  /** Reads a last argument written empty as Excel does (0 or FALSE, `VLOOKUP(x,r,2,)` an exact
   *  match). Any other function is handed its arguments without it, as if it were left out. */
  readsTrailingEmpty?: boolean;
  /** The places beyond the required ones come in groups of this size (a criteria range and its
   *  criterion): a place completing a group cannot be left out. */
  groupSize?: number;
  /** For a function that spills only for some arguments: whether this call (its whole text) may
   *  answer a table. Any other call is read as one value inside an expression, as before. */
  answersTableFor?: (call: string) => boolean;
  /** For a function answering a reference it picks (XLOOKUP): the argument it answers with when one value
   *  decides it, a cell or row it finds written as its reference; null when it answers otherwise. */
  chosenArgument?: (args: string[], context: FunctionContext) => string | null;
  /** Told the shape of table the cell has room for (FunctionContext.refusesTable), when the call is
   *  the cell's whole formula, so a table too large for the sheet need not be built. */
  asksSpillRoom?: boolean;
}

// Functions that take one value in some arguments only (by position from 0): evaluated element by
// element over an array there, while the others read their ranges as ranges (`LOOKUP(A1:A3, B:B, C:C)`).
// Excel takes up to this many range and criteria pairs in COUNTIFS, SUMIFS and the like.
const MAX_CRITERIA_PAIRS = 127;

/** The places of the criteria in a call whose first criteria stands at `first`, one every second argument. */
const criteriaPlaces = (first: number): number[] => Array.from({ length: MAX_CRITERIA_PAIRS }, (_, pair) => first + 2 * pair);

const DATABASE_FUNCTIONS = ["DAVERAGE", "DCOUNT", "DCOUNTA", "DGET", "DMAX", "DMIN", "DPRODUCT", "DSTDEV", "DSTDEVP", "DSUM", "DVAR", "DVARP"];
// A D-function's field may name its column by a cell holding the label, so a reference there is read as
// one: two cells are #VALUE! (`DSUM(A1:F11,E1:F1,A14:A15)`, `INDIRECT("F1:G1")` too), where an array
// constant answers field by field.
const LIFTS_NO_REFERENCE = new Set(DATABASE_FUNCTIONS);

const K_TH_OF_A_LIST = ["LARGE", "SMALL", "PERCENTILE", "PERCENTILE.INC", "PERCENTILE.EXC", "QUARTILE", "QUARTILE.INC", "QUARTILE.EXC", "TRIMMEAN", "QUANTILE"];
const RANK_OF_X_IN_A_LIST = ["PERCENTRANK", "PERCENTRANK.INC", "PERCENTRANK.EXC"];

// Functions that read a list (cash flows, data points, a database) beside arguments that are one value
// each: a guess, a rate, an x, a field, a k, a flag, a count beside MAKEARRAY's LAMBDA. An array in one of
// those makes Excel answer element by element (`LARGE(A1:A9,{1,2})`, `IRR(A1:A3,{0.1,0.2})`), each element
// a call's answer or, for a call that answers a table (SEQUENCE, MAKEARRAY, LINEST), that table's first cell.
const ONE_VALUE_BESIDE_A_LIST: Readonly<Record<string, readonly number[]>> = {
  SEQUENCE: [0, 1, 2, 3],
  MAKEARRAY: [0, 1],
  IRR: [1],
  MIRR: [1, 2],
  XNPV: [0],
  XIRR: [2],
  FORECAST: [0],
  "FORECAST.LINEAR": [0],
  INTERP: [0],
  SPLINE: [0],
  KDE: [1],
  DIST: [0, 1, 3],
  LINEST: [2, 3],
  LOGEST: [2, 3],
  TREND: [3],
  GROWTH: [3],
  ...Object.fromEntries(DATABASE_FUNCTIONS.map((name) => [name, [1]])),
  ...Object.fromEntries(K_TH_OF_A_LIST.map((name) => [name, [1]])),
  ...Object.fromEntries(RANK_OF_X_IN_A_LIST.map((name) => [name, [1, 2]])),
};

// A lookup value, and the column, row or mode beside it, is one value; the table is read whole.
// A criteria is one value too (`SUM(COUNTIF(A:A,{"a","b"}))` counts each); its range is read whole.
// The holidays of WORKDAY and NETWORKDAYS are a list, and so are the delimiters of TEXTBEFORE and TEXTAFTER.
const PARTLY_ELEMENTWISE: Readonly<Record<string, readonly number[]>> = {
  LOOKUP: [0],
  FVSCHEDULE: [0],
  SERIESSUM: [0, 1, 2],
  WORKDAY: [0, 1],
  NETWORKDAYS: [0, 1],
  "WORKDAY.INTL": [0, 1, 2],
  "NETWORKDAYS.INTL": [0, 1, 2],
  TEXTBEFORE: [0, 2, 3, 4, 5],
  TEXTAFTER: [0, 2, 3, 4, 5],
  VLOOKUP: [0, 2, 3],
  HLOOKUP: [0, 2, 3],
  MATCH: [0, 2],
  XMATCH: [0, 2, 3],
  HAS: [1],
  XLOOKUP: [0],
  "FORECAST.ETS": [0],
  "FORECAST.ETS.CONFINT": [0],
  INDEX: [1, 2],
  COUNTIF: [1],
  SUMIF: [1],
  AVERAGEIF: [1],
  COUNTIFS: criteriaPlaces(1),
  SUMIFS: criteriaPlaces(2),
  AVERAGEIFS: criteriaPlaces(2),
  MAXIFS: criteriaPlaces(2),
  MINIFS: criteriaPlaces(2),
  ...ONE_VALUE_BESIDE_A_LIST,
};

// IF, IFERROR and IFNA choose one of their arguments by the first, IFS by its conditions, CHOOSE by its
// index and SWITCH by its expression and case values. An array in a deciding argument makes them answer
// element by element over every argument, paired up (`IF(A1:A3>0,B1:B3,0)`). One value in each makes
// them answer the chosen argument whole, and the others are never evaluated (`IF(FALSE,SORT(A1:A9),1)`
// is 1), as in Excel. The places are given the call's argument count: SWITCH's default does not decide.
const DECIDING_ARGUMENTS: Readonly<Record<string, (argCount: number) => readonly number[]>> = {
  IF: () => [0],
  IFERROR: () => [0],
  IFNA: () => [0],
  IFS: () => criteriaPlaces(0),
  CHOOSE: () => [0],
  SWITCH: (argCount) => [0, ...switchCases(argCount).pairs.map(({ valueAt }) => valueAt)],
};

/** Whether the function named `name` answers one of its arguments whole, a table included. */
export const answersChosenArgument = (name: string): boolean => Object.hasOwn(DECIDING_ARGUMENTS, name.toUpperCase());

/** The places of a choosing function's deciding arguments, for a call with `argCount` arguments. */
const decidingArgumentPlaces = (name: string, argCount: number): readonly number[] => DECIDING_ARGUMENTS[name.toUpperCase()]?.(argCount) ?? [];

/** The places of the arguments that decide which argument a choosing function's `call` answers. */
function decidingPlaces(name: string, call: string): readonly number[] {
  const inner = call.slice(call.indexOf("(") + 1, call.lastIndexOf(")"));
  return decidingArgumentPlaces(name, parseFunctionArgs(inner).length);
}

/** Whether `operand` is a range written over one cell of one sheet (`A1:A1`), which names that cell as `A1` does. */
function isOneCellRange({ kind, text }: ArrayOperand): boolean {
  const bounds = kind === "range" ? parseRangeBounds(text) : null;
  return bounds !== null && !bounds.sheetPrefix.includes(":") && bounds.startRow === bounds.endRow && bounds.startCol === bounds.endCol;
}

/** Whether `operand` is the whole of its argument in `call`, brackets around it allowed. */
const isWholeArgument = (call: string, operand: ArrayOperand): boolean => stripOuterParens(argumentHolding(call, operand.start)) === operand.text;

/** The array operands written in the arguments that decide a choosing function's `call`. A deciding argument that is
 *  a range over one cell is a reference to that cell, decided once on its value as `A1` is; inside an operation
 *  (`A1:A1<>"zz"`) the range still answers an array. */
export const decidingOperands = (name: string, call: string): ArrayOperand[] =>
  argumentArrayOperands(call, CALL_NAMES, decidingPlaces(name, call)).filter((operand) => !(isOneCellRange(operand) && isWholeArgument(call, operand)));

/** Whether a choosing function's `call` may answer a table: an array operand stands in an argument, other than a held
 *  value marked as answering one value, which answers no table as its text written in place would not. */
const choiceMayAnswerTable = (call: string): boolean => argumentArrayOperands(call, CALL_NAMES).some(({ text }) => !isOneValueHold(text));

/** The array operands a call to `name` is evaluated element by element over (none for most functions). */
export function liftedOperands(name: string, call: string): ArrayOperand[] {
  if (isElementwise(name)) return argumentArrayOperands(call, CALL_NAMES);
  if (answersChosenArgument(name)) {
    // A held value marked as answering one value decides as its text written in place would: without a lift.
    const decides = decidingOperands(name, call).some(({ text }) => !isOneValueHold(text));
    return decides ? argumentArrayOperands(call, CALL_NAMES) : [];
  }
  const positions = PARTLY_ELEMENTWISE[name.toUpperCase()];
  if (positions === undefined) return [];
  const operands = argumentArrayOperands(call, CALL_NAMES, positions);
  return LIFTS_NO_REFERENCE.has(name.toUpperCase()) ? operands.filter(({ kind }) => kind !== "range") : operands;
}

// Of those, the ones that answer about an error rather than with it, so an error element must reach
// them; any other function's element that is an error is that error.
const ERROR_READING_FUNCTIONS = new Set([
  "IF",
  "IFERROR",
  "IFNA",
  "ISNUMBER",
  "ISTEXT",
  "ISNONTEXT",
  "ISBLANK",
  "ISERROR",
  "ISERR",
  "ISNA",
  "ISLOGICAL",
  "ERROR.TYPE",
  "VALUETOTEXT",
]);

/** How an error element reaches the elementwise function named `name` (see `ErrorElements`). */
export const errorElementsFor = (name: string): ErrorElements => (ERROR_READING_FUNCTIONS.has(name.toUpperCase()) ? "written" : "answer");

/** The arguments a function's handler is given: a last one written empty is dropped unless the
 *  function reads it (see `readsTrailingEmpty`), reads it as a list value (`=COUNT(1,)` is 2), or
 *  its place cannot be left out (requiredPlace.ts). */
export const handedArguments = (args: string[], definition: FunctionDefinition): string[] => {
  const readsLastEmpty = definition.readsTrailingEmpty === true || emptyListReading(definition.name.toUpperCase()) !== "leftOut";
  const required = isLastPlaceRequired(args.length, definition.minArgs ?? 0, definition.groupSize);
  return readsLastEmpty || required || args.at(-1)?.trim() !== "" ? args : args.slice(0, -1);
};

/** The category a function is listed under; one registered without a category is listed as "Other". */
export const categoryOf = (definition: Pick<FunctionDefinition, "category">): string => definition.category || "Other";

class FunctionRegistry {
  private functions = new Map<string, FunctionDefinition>();
  // A workbook's own functions, visible only while that workbook is being calculated. The
  // registry is one for the whole app, and two open workbooks must not see each other's.
  private overlay: ReadonlyMap<string, FunctionDefinition> | null = null;

  register(def: FunctionDefinition): void {
    this.functions.set(def.name.toUpperCase(), def);
  }

  get(name: string): FunctionDefinition | undefined {
    const key = name.toUpperCase();
    return this.functions.get(key) ?? this.overlay?.get(key);
  }

  hasFunction(name: string): boolean {
    const key = name.toUpperCase();
    return this.functions.has(key) || (this.overlay?.has(key) ?? false);
  }

  /** Whether `name` is one of the engine's own functions, which a workbook may not redefine. */
  isBuiltIn(name: string): boolean {
    return this.functions.has(name.toUpperCase());
  }

  /** Run `calculate` with `functions` (keyed by upper-case name) visible as well. Only for a
   *  synchronous calculation: nothing else can run between setting the overlay and taking it off. */
  withOverlay<T>(functions: ReadonlyMap<string, FunctionDefinition>, calculate: () => T): T {
    const previous = this.overlay;
    this.overlay = functions;
    try {
      return calculate();
    } finally {
      this.overlay = previous;
    }
  }

  getAllFunctions(): FunctionDefinition[] {
    return Array.from(this.functions.values());
  }

  getFunctionsByCategory(): Map<string, FunctionDefinition[]> {
    const categories = new Map<string, FunctionDefinition[]>();

    for (const func of Array.from(this.functions.values()).filter((definition) => definition.internal !== true)) {
      const category = categoryOf(func);
      if (!categories.has(category)) {
        categories.set(category, []);
      }
      categories.get(category)!.push(func);
    }

    return categories;
  }
}

export const functionRegistry = new FunctionRegistry();

/** How a scan of a formula's text tells calls, and calls that may answer a table, from other names. */
export const CALL_NAMES: CallNames = {
  isCall: (name) => isCallableName(name),
  answersTable: (name, call) => {
    const definition = functionRegistry.get(name);
    if (definition?.answersTableFor) return definition.answersTableFor(call);
    if (definition?.spills === true) return true;
    // A choosing function may answer a table it was given in any argument.
    return answersChosenArgument(name) ? choiceMayAnswerTable(call) : liftedOperands(name, call).length > 0;
  },
};

/** Whether `text` is a formula that may answer a table and is not a reference: a call to a
 *  function that may answer one (`SORT(A1:A9)`), an array constant, or an expression over arrays
 *  (`A1:A9*2`). An argument read as a range is then read as that table's cells (`SUM(A1:A9*2)`). */
export function answersTable(text: string): boolean {
  return !isSoleReference(text) && !isRangeWithNonReferenceText(text) && arrayOperands(text, CALL_NAMES).length > 0;
}

/** Whether `text` is one range chain with an operand that is no reference (rangeOperands.ts): no table. */
export const isRangeWithNonReferenceText = (text: string): boolean => text.includes(":") && isRangeWithNonReference(formulaTokens(text, SPREADSHEET_ERRORS));

const FUNCTION_NAME = new RegExp(`^${FUNCTION_NAME_SOURCE}$`, "i");

/** Whether `name` written before "(" in a formula is a function call: any name is, registered or not,
 *  and an unknown one reports #NAME?. A cell on Excel's grid called (`SHA256(A1)`) is #REF! before this is asked. */
export const isCallableName = (name: string): boolean => FUNCTION_NAME.test(name);

/** Whether `name` names a function a formula may write, the engine's own internal ones left out: written
 *  without a call, it is that function as a value. */
export const isFunctionValueName = (name: string): boolean =>
  FUNCTION_NAME.test(name) && functionRegistry.hasFunction(name) && functionRegistry.get(name)?.internal !== true;

/** The arguments the handler of the function named `name` is given for `written`: empty places read as it reads them
 *  (`emptyArgumentsAsRead`), a trailing empty one dropped as `handedArguments` drops it; as written for no function. */
export function argumentsAsRead(name: string, written: string[]): string[] {
  const definition = functionRegistry.get(name);
  return definition === undefined ? written : handedArguments(emptyArgumentsAsRead(name, written), definition);
}

/** Whether `name` is a built-in function a formula may write, the engine's own internal ones left out. */
export const isPublicBuiltIn = (name: string): boolean => functionRegistry.isBuiltIn(name) && functionRegistry.get(name)?.internal !== true;

/**
 * Lenient numeric coercion for range aggregation: anything unreadable is 0.
 * PINNED behaviour (booleans are 0, not Excel's 1/0) — the string parsing lives
 * in numericCoercion.parseNumericString, shared with the strict scalar read.
 */
export function toNumber(value: CellValue): number {
  if (typeof value === "number") return value;
  return parseNumericString(String(value)) ?? 0;
}

/** A value read as a number by a function that takes one, as Excel reads it: an error is that error
 *  (`=SQRT(#N/A)` is #N/A), a logical value 1 or 0, text that is a number that number, and any other
 *  text #VALUE! (`=ROUND("a",1)`), where `toNumber`, for range reads, makes both of the last 0. */
export const numberOrError = (value: CellValue, dateOrder: DateOrder): number | SpreadsheetError => toScalarNumber(value, dateOrder);

/** An argument read as a number (`numberOrError`); one written empty (`ROUND(1.5,)`) and a blank cell
 *  are 0. An error is raised, so the first one, left to right, is the function's answer and later
 *  arguments are not read (`=POWER(#N/A,1/0)` is #N/A). */
export function numberArgument(arg: string, context: FunctionContext): number {
  if (isWrittenEmpty(arg) || context.isBlankReference?.(arg) === true) return EMPTY_ARGUMENT_NUMBER;
  const value = numberOrError(context.evaluateFormula(arg), context);
  if (isSpreadsheetErrorValue(value)) throw propagatedError(value.code);
  return value;
}

/** An argument read as a flag (`flagOf`): one written empty and a blank cell are FALSE. */
export const flagArgument = (arg: string, context: FunctionContext): boolean | SpreadsheetError =>
  flagOf(arg.trim() === "" || context.isBlankReference?.(arg) === true ? null : context.evaluateFormula(arg));

/** A value as text, as Excel writes it: a logical value is TRUE or FALSE, a number as General writes it. */
export function toString(value: CellValue): string {
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  return typeof value === "number" ? generalNumberText(value) : String(value);
}

/** An argument's value as a text function reads it: a blank cell named alone, or a blank element, is "",
 *  as Excel reads a blank cell where text is read (blankElement.ts). */
export function valueReadAsText(arg: string, context: FunctionContext): CellValue {
  if (context.isBlankReference?.(arg) === true) return "";
  if (!context.evaluateKeepingBlanks) return context.evaluateFormula(arg);
  return blankElementRead(scalarOf(context.evaluateKeepingBlanks(arg)), "text");
}
