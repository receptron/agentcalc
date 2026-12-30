import { blankElementsAsZero } from "./blankElement";
import { parseFunctionArgs } from "./expressionText";
import { FUNCTION_NAME_SOURCE } from "./functionName";
import { closesBeforeEnd } from "./callExtent";
import { bindingScopes, isBoundAt } from "./bindingScopes";
import { isPermittedValueLet } from "./permittedValueLet";
import { cellsOf, isCellArray, scalarOf } from "./cellArray";
import type { EvaluatorContext } from "./evaluatorContext";
import { calledCriteriaCells } from "./lookupBlankCells";
import { calledRangeCells } from "./calledRangeCells";
import { stripOuterParens } from "./outerParens";
import { callParts } from "./unionCalls";
import type { WrittenCall } from "./topLevelCalls";
import { isBareName, writtenNames, type WrittenName } from "./calledText";
import { isToolPakFunction } from "./emptyArgumentRefusal";
import { answersAnew, callAnswersAnew, calledNames, calledNamesAt } from "./answersAlike";
import type { OperandRead } from "./arrayEvaluation";
import { blankedLiterals } from "./percentOperator";
import { blankedWords, holdsChoiceHandingDraw } from "./drawnChoiceText";
import { mayAnswerUnion } from "./unionReach";
import { readsAgainAlike } from "./rereadValueText";
import { callsNothing } from "./valueCallRangeEnd";
import { answersTable, categoryOf, functionRegistry } from "./registry";
import { randomCallsMade } from "./randomCalls";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import { isFormulaError, propagatedError } from "./formulaError";
import { rangeArgumentPlaces } from "./rangeArguments";
import { MAX_CALL_ARGUMENTS } from "./callArgumentLimit";
import type { CellCoordinates } from "./cellCoordinates";
import type { CellArray, FormulaValue } from "./types";

export const DRAWS_A_CHART = "SPARKLINE";

/** Whether an argument's value read ahead may stand for the call's own reading of it: every name written in it
 *  (outside literals) is a reference, a logical or a call `keptCall` permits that answers alike and draws no
 *  chart. A bare name may be a callback the call invokes (`MAP(x,RANDBETWEEN)`), so its value is read again. */
export function keepsValue(text: string, keptCall: (name: string) => boolean): boolean {
  const blanked = blankedLiterals(text);
  return writtenNames(text).every((written) => {
    const name = written.name.toUpperCase();
    if (isBareName(written)) return false;
    return written.callOpen === -1 || (keptCall(name) && !callAnswersAnew(blanked, name, written.start) && name !== DRAWS_A_CHART);
  });
}

const isPureCall = (blanked: string, name: string, start: number): boolean =>
  keptCall(name) && !callAnswersAnew(blanked, name, start) && name !== DRAWS_A_CHART;

/** Whether every call or callback `text` names is a built-in answering alike and drawing no chart, or a name a LET or
 *  LAMBDA in it binds spelled as no built-in, so evaluating it again changes nothing (`keepsValue` without its refusal
 *  of every bare name). A bound name spelled as a chart or a draw is refused: it may be called before its binding. */
export function callsOnlyPureFunctions(text: string): boolean {
  const scopes = bindingScopes(text);
  const blanked = blankedLiterals(text);
  const permitted = (name: string, start: number): boolean =>
    isPureCall(blanked, name, start) || (isBoundAt(scopes, name, start) && !functionRegistry.isBuiltIn(name));
  // `writtenNames` skips a name just after `:`, a range's end, where `B1:SPARKLINE(…)` still calls it.
  const calls = calledNamesAt(blanked);
  return (
    calls.every(({ name, start }) => permitted(name.toUpperCase(), start)) &&
    writtenNames(text).every((written) => (written.callOpen === -1 && !isBareName(written)) || permitted(written.name.toUpperCase(), written.start))
  );
}

/** Whether a call's value may be kept: a built-in function that reads no formula text from cells, as a database
 *  function's computed criteria do (a criteria cell may draw a chart). */
export const keptCall = (name: string): boolean => {
  const definition = functionRegistry.isBuiltIn(name) ? functionRegistry.get(name) : undefined;
  return definition !== undefined && categoryOf(definition) !== "Database";
};

/** `read` of `text` in `cell`, its value handed to `keep` when it may stand for the call's own reading: not an error,
 *  no random call made while reading it, and every name in it one `keepsValue` permits. */
export function readKeeping(
  text: string,
  read: (text: string) => FormulaValue,
  cell: CellCoordinates | undefined,
  keep: (value: FormulaValue) => void,
): FormulaValue {
  const drawsBefore = randomCallsMade(cell);
  const value = read(text);
  if (!isSpreadsheetErrorValue(value) && randomCallsMade(cell) === drawsBefore && keepsValue(text, keptCall)) keep(value);
  return value;
}

/** The key an argument's kept value is found by: brackets around the whole argument read the same. */
export const keptKey = (text: string): string => stripOuterParens(text.trim()).trim();

// Every whole name in the blanked text, called or bare: the name scanner skips one right after `:` or a digit, and a
// LET may bind a Database function to another name (`LET(SUM,DSUM,SUM(…))`).
const WHOLE_NAME_SOURCE = String.raw`[\p{L}_\\][\p{L}\p{N}_.]*`;
const WHOLE_NAME = new RegExp(WHOLE_NAME_SOURCE, "gu");
// What follows a sheet qualifier written bare, alone or a 3-D span's first sheet (`DSUM!A2`, `DSUM:'My Sheet'!A2`).
const QUALIFIER_END = new RegExp(String.raw`(?::(?:${WHOLE_NAME_SOURCE}|'(?:[^']|'')+'))?!`, "uy");

/** Every whole name in the blanked text but sheet qualifiers, which name a sheet and never a function. */
const namesBeyondSheets = (blanked: string): string[] =>
  [...blanked.matchAll(WHOLE_NAME)].flatMap((match) => {
    QUALIFIER_END.lastIndex = match.index + match[0].length;
    return QUALIFIER_END.test(blanked) ? [] : [match[0]];
  });

/** Whether `name`, written anywhere, may draw a chart or read formula text from cells when calculated. */
const refusesKeeping = (name: string): boolean => {
  const upper = name.toUpperCase();
  return upper === DRAWS_A_CHART || (functionRegistry.isBuiltIn(upper) && !keptCall(upper));
};

/** Whether a call operand's value may stand for the call's own reading of it: it names no chart, which each
 *  calculation draws anew, and calls only built-ins that read no formula text from cells. A draw is kept, as the value
 *  is the one draw the call makes, and so is a bare name, since the operand is calculated whole, never invoked. */
export const keepsOperand = (text: string): boolean => {
  const blanked = blankedLiterals(text);
  return !namesBeyondSheets(blanked).some(refusesKeeping) && calledNames(blanked).every((name) => keptCall(name.toUpperCase()));
};

/** Whether `text` is written exactly once across `args`, inside another argument included. */
const ARGUMENT_JOINT = "\u0000";
const writtenOnce = (args: readonly string[], text: string): boolean => args.join(ARGUMENT_JOINT).split(text).length === 2;

/** Whether an argument may hand the call a callback (`LAMBDA(…)` or a bare name), whose body the call evaluates
 *  through its own readers, with names written in, so a body may come to read like the operand. */
/** Whether `arg` may hand a function to the call: it writes a bare name or a LAMBDA. */
export const mayHandCallback = (arg: string): boolean =>
  writtenNames(arg).some((written) => isBareName(written) || (written.callOpen !== -1 && written.name.toUpperCase() === "LAMBDA"));

/** Whether `arg` is a plain value: it draws nothing and writes no call or bare name (literals, references, operators). */
const isPlainValue = (arg: string): boolean => callsNothing(arg) && writtenNames(arg).every((written) => written.callOpen === -1 && !isBareName(written));

/** Whether `arg` is one LET written whole that answers no union, whose probing could read it apart from the kept read. */
const isOwnNamesLet = (arg: string): boolean => isWholeLet(arg) && !mayAnswerUnion(arg, (called) => functionRegistry.isBuiltIn(called));

/** Whether the call `name` over `args` reads a whole LET argument's names as its values. Permitted only for a ToolPak
 *  function, which takes no callback, with one such LET and every other argument a plain value; any other call keeps
 *  the rule below. */
const letNamesAreValues = (name: string, args: readonly string[]): boolean => {
  if (!isToolPakFunction(name)) return false;
  const others = args.filter((arg) => !isPlainValue(arg));
  return others.length === 1 && others.every(isOwnNamesLet);
};

function drawsAnew(arg: string): boolean {
  const blanked = blankedLiterals(arg);
  return calledNamesAt(blanked).some(({ name, start }) => callAnswersAnew(blanked, name, start)) || handsDrawOnly(arg);
}

/** Whether `arg` is a choice handing a draw to a helper by name that can answer no reference (`holdsChoiceHandingDraw`):
 *  its bare names are built-in draws a helper calls, no callback whose body could read like the operand, so it draws
 *  and is kept as a call of the draw is. */
const handsDrawOnly = (arg: string): boolean => holdsChoiceHandingDraw(arg, (name) => functionRegistry.isBuiltIn(name));

/** Keeps a one-cell call operand's value (any shape for one that draws), calculated to decide how the call `name` is lifted, for the call's own
 *  reading of it: only where it is a whole argument (a reading of a larger one never asks for it), its text is written
 *  once in the call (an operand written again, alone or inside another
 *  argument, draws on its own), no other argument may hand a callback, the call is one `keptCall` permits (a Database
 *  function reads criteria formulas through the same readers), and `keepsOperand` permits it. An error or failure is kept
 *  where the operand draws (as its error value) or `readsAlike` (an error value as it is, a failure in `failures`, to be
 *  thrown again). */
export const operandKeeper =
  (name: string, args: readonly string[], values: Map<string, FormulaValue>, failures: KeptFailures = new Map()) =>
  (text: string, value: FormulaValue, afterFailure = false, read?: OperandRead): void => {
    // Past Excel's argument count a failed probe does not replay its earlier operands, since each keep scans every argument.
    if (afterFailure && args.length > MAX_CALL_ARGUMENTS) return;
    const key = keptKey(text);
    const others = args.filter((arg) => keptKey(arg) !== key);
    if (others.length === args.length || !keptCall(name) || !writtenOnce(args, key) || others.some(mayHandCallback)) return;
    if (!keepsOperand(text)) return;
    const failure = read?.failure;
    if (failure !== undefined && !drawsAnew(text)) {
      if (readsAlike(text, read)) failures.set(key, failure);
      return;
    }
    if (keepsReadValue(text, value, read)) values.set(key, value);
  };

/** Whether the value the probe read for `text` is kept: one cell, or any shape for an operand that draws; an error only
 *  where the operand draws or `readsAlike`. */
const keepsReadValue = (text: string, value: FormulaValue, read: OperandRead | undefined): boolean => {
  const drawn = drawsAnew(text);
  const oneCell = !isCellArray(value) || (value.length === 1 && value[0]?.length === 1);
  const lone = isCellArray(value) ? value[0]?.[0] : value;
  return (oneCell || drawn) && (!isSpreadsheetErrorValue(lone) || drawn || readsAlike(text, read));
};

/** Whether an operand the probe read fails or errs alike when read again: the probe's reading of it took no draw, its
 *  text names no clock or draw, and it hands no function by name (a workbook function may keep state). */
const readsAlike = (text: string, read: OperandRead | undefined): boolean =>
  read !== undefined && !read.drew && !namesBeyondSheets(blankedLiterals(text)).some(answersAnew) && handsNoFunction(text);

/** Whether every bare name in `text` is one a LET or LAMBDA in it binds, spelled as no function the workbook knows: a
 *  binding scope spans the whole LET, so a later binding of a function's name would hide its earlier use. */
export function handsNoFunction(text: string): boolean {
  const scopes = bindingScopes(text);
  return writtenNames(text).every(
    (written) => !isBareName(written) || (isBoundAt(scopes, written.name.toUpperCase(), written.start) && !functionRegistry.hasFunction(written.name)),
  );
}

/** The failures of call operands a lift's probe read, by key, each thrown again where the call reads that operand. */
export type KeptFailures = Map<string, unknown>;

const NO_FAILURES: ReadonlyMap<string, unknown> = new Map();

/** Whether `operandKeeper` keeps a whole drawing argument `text` of the call `name` over `args` for the call's own
 *  reading, decided from the text alone, so a value drawn for the call's lift is not drawn again where it falls back. */
/** Whether reading `text`, an argument of the call `name`, again after a lift falls back answers as the first read: every
 *  call in it is one the call's reading keeps (`keepsOperand`, no Database criteria read again), and it takes no draw or
 *  the call keeps its value (`keepsDrawnArgument`). */
export const readsAlikeAgain = (name: string, args: readonly string[], text: string): boolean =>
  keepsOperand(text) && (!drawsAnew(text) || keepsDrawnArgument(name, args, text));

export function keepsDrawnArgument(name: string, args: readonly string[], text: string): boolean {
  const key = keptKey(text);
  const others = args.filter((arg) => keptKey(arg) !== key);
  if (others.length === args.length || args.length > MAX_CALL_ARGUMENTS || !keptCall(name)) return false;
  return writtenOnce(args, key) && !others.some(mayHandCallback) && drawsAnew(text) && keepsOperand(text);
}

/** Whether a whole drawing argument of a call keeps the value its first served reading draws, for the call's later
 *  readings: it is written once in the call, every name in it is a call `keptCall` permits and no chart, `keepsOperand`
 *  permits it (it also sees a name right after `:`), and no other argument may hand a callback that could read like it. */
const keepsDrawn = (arg: string, joined: string, othersHandCallback: boolean, ownNames: boolean, permitsValueLet: boolean): boolean =>
  !othersHandCallback && joined.split(keptKey(arg)).length === 2 && keepsDrawnNames(arg, ownNames && isWholeLet(arg), permitsValueLet) && keepsOperand(arg);

const WHOLE_LET = /^LET\(/i;

/** Whether the call `name` of `args` is one of `cellCalls`, those the cell's formula writes at its top. */
export const isCellCall = (name: string, args: readonly string[], cellCalls: () => readonly WrittenCall[]): boolean =>
  cellCalls().some(
    (call) => call.name === name && call.args.length === args.length && call.args.every((arg, place) => keptKey(arg) === keptKey(args[place] ?? "")),
  );

/** Whether `arg` is one LET call written whole, so the read that keeps it is the one that evaluates it. */
const isWholeLet = (arg: string): boolean => {
  const written = stripOuterParens(arg.trim());
  return WHOLE_LET.test(written) && callParts(written)?.name === "LET";
};

/** Whether every name written in `text` is a call `keptCall` permits that draws no chart: a bare name may be a callback,
 *  unless `ownNames` and a LET in `text` binds it, spelled as no built-in. Where `permitsValueLet`, a LET
 *  permittedValueLet.ts permits is kept too. */
function keepsDrawnNames(text: string, ownNames: boolean, permitsValueLet: boolean): boolean {
  if (permitsValueLet && isWholeLet(text) && !WRITES_TEXT.test(text) && isPermittedValueLet(blankedWords(text.trim()), LET_RULES)) return true;
  const handsDraw = handsDrawOnly(text);
  const scopes = ownNames ? bindingScopes(text) : [];
  const boundInText = (written: WrittenName): boolean =>
    isBoundAt(scopes, written.name.toUpperCase(), written.start) && !functionRegistry.isBuiltIn(written.name);
  return writtenNames(text).every(
    (written) =>
      (!isBareName(written) || handsDraw || boundInText(written)) &&
      (written.callOpen === -1 || (keptCall(written.name.toUpperCase()) && written.name.toUpperCase() !== DRAWS_A_CHART)),
  );
}

// A permitted LET is read again, so its calls are only those answering from numbers, logicals and errors alone: no
// reference, sampler, clock or text, which may read as a date in the year the second read sees.
const NUMERIC_CALLS = new Set(
  "IF IFS IFERROR IFNA CHOOSE SWITCH AND OR NOT XOR NA ISERROR ISERR ISNA ISNUMBER ABS SIGN INT TRUNC ROUND ROUNDUP ROUNDDOWN MOD POWER SQRT EXP LN LOG LOG10 MIN MAX SUM PRODUCT".split(
    " ",
  ),
);
// A string literal or a joining `&` writes text.
const WRITES_TEXT = /["&]/;

const LET_RULES = {
  isPermittedCall: (name: string): boolean => NUMERIC_CALLS.has(name) && keptCall(name),
  isBuiltIn: (name: string): boolean => functionRegistry.isBuiltIn(name),
};

/** The drawn arguments a call keeps, by key, each saying whether it stands at one of the call's range places. */
export type DrawnKeys = ReadonlyMap<string, boolean>;

const NO_KEYS: DrawnKeys = new Map();

/** The keys of the whole arguments of `name`'s call that draw and that `keepsDrawn` permits; the cheap draw check
 *  first, so a call drawing nothing scans no sibling. A permitted LET is kept only at a range place of a call that is
 *  `isCellCall`, since a call around it may read it again, each read drawing anew, and only as the call's one drawing
 *  argument as written (taken from `handedArgs`, before a range is settled into a value), since a reader or a probe may
 *  take another draw before it. */
export const drawnArgumentKeys = (
  name: string,
  args: readonly string[],
  isCellCall: () => boolean = () => false,
  handedArgs: readonly string[] = args,
): DrawnKeys => {
  const firstDrawing = firstDrawingPlace(handedArgs);
  const drawingArguments = handedArgs.filter(drawsAnew).length;
  const drawing = args.map(drawsAnew);
  if (!drawing.includes(true) || !keptCall(name) || args.length > MAX_CALL_ARGUMENTS) return NO_KEYS;
  const places = new Set(rangeArgumentPlaces(name, args.length));
  const joined = args.join(ARGUMENT_JOINT);
  const handsCallback = args.map((arg) => mayHandCallback(arg) && !handsDrawOnly(arg));
  const callbacks = handsCallback.filter(Boolean).length;
  const ownNames = letNamesAreValues(name, args);
  // An argument written once is the only one with its key, so the others hand a callback unless it is the only one.
  const kept = (arg: string, place: number): boolean =>
    drawing[place] === true &&
    keepsDrawn(
      arg,
      joined,
      callbacks > (handsCallback[place] === true ? 1 : 0),
      ownNames,
      place === firstDrawing && drawingArguments === 1 && places.has(place) && isWholeLet(arg) && isCellCall(),
    );
  return new Map(args.flatMap<[string, boolean]>((arg, place) => (kept(arg, place) ? [[keptKey(arg), places.has(place)]] : [])));
};

/** Whether `rewritten`, a call rewritten whole from one written with `argsText`, keeps as many drawing arguments: a
 *  rewrite that read a draw ahead (a lifted MATCH's match type) has taken it before the range reader could. */
export function keepsDrawingArguments(argsText: string, rewritten: string): boolean {
  const drawingIn = (args: readonly string[]): number => args.filter(drawsAnew).length;
  const rewrittenArgs = rewritten.slice(rewritten.indexOf("(") + 1, rewritten.lastIndexOf(")"));
  return drawingIn(parseFunctionArgs(argsText)) === drawingIn(parseFunctionArgs(rewrittenArgs));
}

/** The place of the first of `args` that draws, or -1. */
export const firstDrawingPlace = (args: readonly string[]): number => args.findIndex(drawsAnew);

const SOLE_CALL = new RegExp(`^(${FUNCTION_NAME_SOURCE})\\((.*)\\)$`, "is");

/** Whether `text` is one call written whole, nothing outside its brackets, that writes a LET it may keep
 *  (`writesRangeLet`): only such a call is read again unpadded, any other keeping its padded reading. */
export function isSoleRangeLetCall(text: string): boolean {
  const [, name, argsText] = text.match(SOLE_CALL) ?? [];
  return name !== undefined && argsText !== undefined && !closesBeforeEnd(argsText) && writesRangeLet(name.toUpperCase(), parseFunctionArgs(argsText));
}

/** Whether `name`'s call writes a whole LET as its one drawing argument, at a range place: the only LET
 *  `drawnArgumentKeys` may keep. */
export function writesRangeLet(name: string, args: readonly string[]): boolean {
  const firstDrawing = firstDrawingPlace(args);
  return (
    firstDrawing >= 0 &&
    args.filter(drawsAnew).length === 1 &&
    rangeArgumentPlaces(name, args.length).includes(firstDrawing) &&
    isWholeLet(args[firstDrawing] ?? "")
  );
}

const grid = (value: FormulaValue): CellArray => (isCellArray(value) ? value : [[value]]);

/** The table `values` kept for an argument read ahead, blank elements kept; undefined where none was kept, or where
 *  its text is written elsewhere among `args` too, as the value kept may then be another place's reading of it. */
export const keptTableIn =
  (values: ReadonlyMap<string, FormulaValue>, args: readonly string[]) =>
  (arg: string): CellArray | undefined => {
    const key = keptKey(arg);
    const value = writtenOnce(args, key) ? values.get(key) : undefined;
    return value === undefined ? undefined : grid(value);
  };
/** A value a call's range place read ahead anew, and whether reading it drew. */
export interface RangePlaceRead {
  readonly value: FormulaValue;
  readonly drew: boolean;
}

/** Each value a call's range places read ahead anew, by the text read. */
export type RangePlaceReads = Map<string, RangePlaceRead[]>;

/** The one reading noted for `arg`'s text; undefined where it was read more often than once, or not at all. */
const soleRead = (reads: ReadonlyMap<string, readonly RangePlaceRead[]>, arg: string): RangePlaceRead | undefined => {
  const [read, ...more] = reads.get(keptKey(arg)) ?? [];
  return more.length > 0 ? undefined : read;
};

/** The table read ahead for an argument, blank elements kept: only where that text was read once for the call and no
 *  other argument of the call is written alike, so the value is that argument's own reading. */
export const readAheadTableIn =
  (reads: ReadonlyMap<string, readonly RangePlaceRead[]>, args: readonly string[]) =>
  (arg: string): CellArray | undefined => {
    const read = soleRead(reads, arg);
    const alone = args.filter((written) => keptKey(written) === keptKey(arg)).length === 1;
    return read === undefined || !alone ? undefined : grid(read.value);
  };

// The calls a text read again alike may write: those of a permitted LET, a chart's value, a length and a position.
const REREAD_CALLS: ReadonlySet<string> = new Set([...NUMERIC_CALLS, "LEN", "N", "SPARKLINE", "XMATCH"]);

const isRereadCall = (name: string): boolean => REREAD_CALLS.has(name) && functionRegistry.isBuiltIn(name);

/** Whether `arg` is written alike by no other argument but the call's first, which a lookup reads after its range places
 *  are read ahead, so reusing the reading leaves its draws and charts where the same call with them bound by LET does. */
const alikeOnlyFirst = (args: readonly string[], arg: string): boolean =>
  args.filter((written, place) => place > 0 && keptKey(written) === keptKey(arg)).length <= 1;

/** The table read ahead for an argument whose reading drew nothing, blank elements kept: only where that text was read
 *  once for the call, no draw was counted, `readsAgainAlike` permits it, and only the call's first argument writes it
 *  alike besides (`alikeOnlyFirst`), so reading it again, at its place or there, answers this value. A reading that drew
 *  stands only for its own place (`readAheadTableIn`). */
export const undrawnReadAheadTableIn =
  (reads: ReadonlyMap<string, readonly RangePlaceRead[]>, args: readonly string[]) =>
  (arg: string): CellArray | undefined => {
    const read = soleRead(reads, arg);
    const permitted = read !== undefined && !read.drew && alikeOnlyFirst(args, arg) && readsAgainAlike(arg, isRereadCall);
    return permitted ? grid(read.value) : undefined;
  };
const rawCells = (value: FormulaValue) => cellsOf(blankElementsAsZero(value));
const numericCells = (value: FormulaValue) => calledRangeCells(cellsOf(value), { numericOnly: true });
const filledCells = (value: FormulaValue) => calledRangeCells(cellsOf(value), { numericOnly: false, skipBlanks: true });

type Reader<T> = (text: string) => T;

function fromValues(found: (text: string) => FormulaValue | undefined, enabled: boolean) {
  return <T>(read: Reader<T> | undefined, project: (value: FormulaValue) => T, calledOnly = false) => {
    if (!enabled || !read) return read;
    return (text: string): T => {
      if (calledOnly && !answersTable(text)) return read(text);
      const value = found(text);
      return value === undefined ? read(text) : project(value);
    };
  };
}

/** `found`, for a table reading: a kept error at a range place fails the call with it, as the same error bound by LET
 *  and written there does (read as a one-cell table a lookup would pass over it); anywhere else it is that cell. */
const failingAtRangePlace =
  (found: (text: string) => FormulaValue | undefined, drawnKeys: DrawnKeys) =>
  (text: string): FormulaValue | undefined => {
    const value = found(text);
    if (isSpreadsheetErrorValue(value) && drawnKeys.get(keptKey(text)) === true) throw propagatedError(value.code);
    return value;
  };

/** The value kept for `text`: one read ahead, or for a key in `drawnKeys` the value its first served reading draws,
 *  an error included, so no later reading of the call draws again. */
function keptFinder(context: EvaluatorContext, values: ReadonlyMap<string, FormulaValue>, drawnKeys: DrawnKeys, failures: ReadonlyMap<string, unknown>) {
  const kept = new Map(values);
  const failed = new Map<string, unknown>(failures);
  const evaluate = context.evaluateKeepingBlanks;
  return (text: string): FormulaValue | undefined => {
    const key = keptKey(text);
    if (failed.has(key)) throw failed.get(key);
    if (kept.has(key) || !drawnKeys.has(key) || !evaluate) return kept.get(key);
    const value = keptOrFailed(
      () => evaluate(text),
      (failure) => failed.set(key, failure),
    );
    kept.set(key, value);
    return value;
  };
}

/** What `draw` answers; a formula failure is handed to `fail` and thrown on, so every later reading fails alike. */
function keptOrFailed(draw: () => FormulaValue, fail: (failure: unknown) => void): FormulaValue {
  try {
    return draw();
  } catch (failure) {
    if (isFormulaError(failure)) fail(failure);
    throw failure;
  }
}

// Only calls that answer tables go through evaluation in the flat range and criteria readers.
// The one-cell table readers need shape information the ordinary evaluation already collapsed.
export function withComputedRanges(
  context: EvaluatorContext,
  values: ReadonlyMap<string, FormulaValue>,
  drawnKeys: DrawnKeys = NO_KEYS,
  failures: ReadonlyMap<string, unknown> = NO_FAILURES,
): EvaluatorContext {
  if (!values.size && !drawnKeys.size && !failures.size) return context;
  const found = keptFinder(context, values, drawnKeys, failures);
  const whole = fromValues(found, context.evaluateValue !== undefined);
  const kept = fromValues(found, context.evaluateValue !== undefined && context.evaluateKeepingBlanks !== undefined);
  const tables = failingAtRangePlace(found, drawnKeys);
  const wholeTable = fromValues(tables, context.evaluateValue !== undefined);
  const keptTable = fromValues(tables, context.evaluateValue !== undefined && context.evaluateKeepingBlanks !== undefined);
  return {
    ...context,
    evaluateFormula: (text) => {
      const value = found(text);
      return value === undefined ? context.evaluateFormula(text) : scalarOf(blankElementsAsZero(value));
    },
    evaluateValue: whole(context.evaluateValue, blankElementsAsZero),
    evaluateKeepingBlanks: kept(context.evaluateKeepingBlanks, (value) => value),
    getCalledTableKeepingBlanks: keptTable(context.getCalledTableKeepingBlanks, grid),
    getRangeGrid: wholeTable(context.getRangeGrid, (value) => grid(blankElementsAsZero(value))),
    getRangeValues: wholeTable(context.getRangeValues, numericCells, true) ?? context.getRangeValues,
    getFilledRangeValues: wholeTable(context.getFilledRangeValues, filledCells, true),
    getRangeNumbersKeepingBlanks: wholeTable(context.getRangeNumbersKeepingBlanks, numericCells, true),
    getRangeValuesRaw: wholeTable(context.getRangeValuesRaw, rawCells, true),
    getRangeValuesKeepingBlanks: wholeTable(context.getRangeValuesKeepingBlanks, rawCells, true),
    getCriteriaRangeCells: keptTable(context.getCriteriaRangeCells, (value) => calledCriteriaCells(cellsOf(value)), true),
  };
}
