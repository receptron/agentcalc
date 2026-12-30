/**
 * The arguments a function reads as a range, and the error one of them is.
 *
 * `=COUNTIF(#VALUE!,1)` answers `#VALUE!` in Excel: an error where a range is read is the call's
 * answer, written there or given by a calculation (`COUNTIF(NA(),1)`). The engine also writes errors
 * there itself, `#REF!` for a range whose ends name different sheets and `#VALUE!` for a reference
 * across sheets a function does not take.
 */

import { stripOuterParens } from "./outerParens";
import { loneWrittenError } from "./errorLiterals";
import { isUnion, unionPieces } from "./referenceAreas";
import { sheetNameMatching } from "./sheetNames";
import { splitSheetReference } from "./sheetReference";
import { isSoleReference } from "./spillCandidate";
import { namesOnlyKnownSheets } from "./valueCallRangeEnd";
import { answersWrittenValueDrawingNothing, type BuiltIns } from "./writtenValueChoice";
import { REGISTERED_BUILT_INS } from "./registeredBuiltIns";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetErrorCode } from "./spreadsheet-errors";
import type { FormulaValue } from "./types";

/** Places from `first` on, every `step`, up to `argCount`. */
const everyFrom = (first: number, step: number, argCount: number): number[] =>
  Array.from({ length: Math.max(0, Math.ceil((argCount - first) / step)) }, (_, index) => first + step * index);

const PAIR_STEP = 2;

/** The criteria ranges of a call whose pairs start at `first`; none when a pair is incomplete, so the
 *  function reports the argument count itself. */
const pairedRanges = (first: number, argCount: number): number[] => ((argCount - first) % PAIR_STEP === 0 ? everyFrom(first, PAIR_STEP, argCount) : []);
const summedAndPaired = (argCount: number): number[] => (pairedRanges(1, argCount).length > 0 ? [0, ...pairedRanges(1, argCount)] : []);
const fixed =
  (...places: number[]) =>
  (): readonly number[] =>
    places;

// A criteria function's ranges stand before each criteria; SUMIFS and the like put the summed
// range first. A lookup's table or arrays follow its lookup value.
const RANGE_PLACES: Readonly<Record<string, (argCount: number) => readonly number[]>> = {
  COUNTIF: fixed(0),
  SUMIF: fixed(0, 2),
  AVERAGEIF: fixed(0, 2),
  COUNTIFS: (argCount) => pairedRanges(0, argCount),
  SUMIFS: summedAndPaired,
  AVERAGEIFS: summedAndPaired,
  MAXIFS: summedAndPaired,
  MINIFS: summedAndPaired,
  VLOOKUP: fixed(1),
  HLOOKUP: fixed(1),
  MATCH: fixed(1),
  XMATCH: fixed(1),
  HAS: fixed(0),
  HASANY: fixed(0),
  HASALL: fixed(0),
  XLOOKUP: fixed(1, 2),
  LOOKUP: fixed(1, 2),
  INDEX: fixed(0),
  OFFSET: fixed(0),
  TRIMRANGE: fixed(0),
  ANCHORARRAY: fixed(0),
  ROWS: fixed(0),
  COLUMNS: fixed(0),
  ROW: fixed(0),
  COLUMN: fixed(0),
  COUNTBLANK: fixed(0),
};

/** Whether the function named `name` reads any argument as a range. */
export const readsRangeArguments = (name: string): boolean => RANGE_PLACES[name.toUpperCase()] !== undefined;

// A decider calling such a function is refused: its own range reading would be repeated with every read of the choice.
const VALUE_CHOICE_BUILT_INS: BuiltIns = { ...REGISTERED_BUILT_INS, readsRanges: readsRangeArguments };

/** The places the function named `name` reads as a range, in a call with `argCount` arguments. */
export const rangeArgumentPlaces = (name: string, argCount: number): readonly number[] =>
  (RANGE_PLACES[name.toUpperCase()]?.(argCount) ?? []).filter((place) => place < argCount);

// Their other arguments are criteria, matched against the cells rather than passed on as an error
// (`COUNTIF(A1:A3,NA())` counts the #N/A cells).
const CRITERIA_FUNCTIONS = new Set(["COUNTIF", "SUMIF", "AVERAGEIF", "COUNTIFS", "SUMIFS", "AVERAGEIFS", "MAXIFS", "MINIFS"]);

/** The arguments before `place` the function reads as one value and passes an error of on. */
function earlierValueArguments(name: string, args: readonly string[], places: readonly number[], place: number): readonly string[] {
  if (CRITERIA_FUNCTIONS.has(name.toUpperCase())) return [];
  return args.slice(0, place).filter((_, at) => !places.includes(at));
}

const NAMES_REFERENCE_CALL = /^(?:IF|IFS|IFERROR|IFNA|CHOOSE|SWITCH|LET|INDEX|OFFSET|INDIRECT|TRIMRANGE|ANCHORARRAY)\s*\(/i;

/** Whether an argument, as written, may name a reference: a reference, or a call that may answer one.
 *  Only then is the call's deciding argument evaluated ahead of the call. */
export const mayNameReference = (arg: string): boolean => {
  const inner = stripOuterParens(arg.trim()).trim();
  return isSoleReference(inner) || NAMES_REFERENCE_CALL.test(inner);
};

/** How the argument at a range place is read, for the error it is. */
export interface RangeReading {
  /** The reference, union or error code the argument names, or null when it names none. */
  readonly referenceOf: (arg: string) => string | null;
  /** Whether the argument may be evaluated ahead of the call (a draw is not). */
  readonly decidedAhead: (arg: string) => boolean;
  /** Whether the argument, not decided ahead, is a range that is an error whatever it draws (valueCallRangeEnd.ts):
   *  where it is read first (`readsFirst`), it is evaluated ahead once, as the call reading it is then never run. */
  readonly endsAtValue?: ((arg: string) => boolean) | undefined;
  /** The argument's value. */
  readonly evaluate: (arg: string) => FormulaValue;
  /** The workbook's sheets, when known: a reference to any other sheet is #REF!. */
  readonly sheetNames?: readonly string[] | undefined;
}

/** #REF! when a piece of the reference or union `reference` names a sheet the workbook does not have. */
function missingSheetError(reference: string, sheetNames: readonly string[] | undefined): SpreadsheetErrorCode | undefined {
  if (sheetNames === undefined) return undefined;
  const missing = (unionPieces(reference) ?? []).some((piece) => {
    const sheet = splitSheetReference(piece)?.sheetName;
    return sheet !== undefined && sheetNameMatching(sheetNames, sheet) === null;
  });
  return missing ? "#REF!" : undefined;
}

/** Whether `arg` is nothing but a reference on a sheet the workbook does not have. */
export function namesMissingSheet(arg: string, sheetNames: readonly string[] | undefined): boolean {
  const inner = stripOuterParens(arg.trim()).trim();
  return isSoleReference(inner) && missingSheetError(inner, sheetNames) !== undefined;
}

/** The error code `text` is, when it is one. */
const errorCodeOf = (text: string): SpreadsheetErrorCode | undefined => loneWrittenError(text);

/**
 * The error the argument at a range place is: written there, or given by a calculation that names no
 * reference (`NA()`, `IF(TRUE,#N/A)`, `INDEX(A1:A3,9)`). An argument naming a reference is read by the
 * function as that reference, an error cell in it too; one on a sheet the workbook does not have is #REF!. An error named ahead counts only when the
 * argument's value is that error: a reference call read ahead may not follow what it holds
 * (`OFFSET(IF(TRUE,A1),0,0)` is A1, though OFFSET read ahead sees no reference in `IF(TRUE,A1)`).
 */
export function computedRangeError(arg: string, reading: RangeReading, readsFirst: () => boolean = () => false): SpreadsheetErrorCode | undefined {
  const inner = stripOuterParens(arg.trim()).trim();
  const written = errorCodeOf(inner);
  if (written !== undefined || inner === "") return written;
  if (isSoleReference(inner)) return missingSheetError(inner, reading.sheetNames);
  if (isUnion(arg.trim())) return missingSheetError(arg.trim(), reading.sheetNames);
  // A choice answering only written values names no reference: it is asked for the error it names only once its value
  // is one, as asking decides it once more than the call does.
  if (answersWrittenValueDrawingNothing(inner, VALUE_CHOICE_BUILT_INS) && reading.decidedAhead(inner))
    return decidedAheadError(reading.evaluate(inner), () => errorCodeOf(reading.referenceOf(inner) ?? ""));
  const named = reading.referenceOf(inner);
  const namedError = named === null ? undefined : errorCodeOf(named);
  if (named !== null && namedError === undefined) return missingSheetError(named, reading.sheetNames);
  if (!reading.decidedAhead(inner)) return drawsToItsError(inner, reading, readsFirst) ? valueRangeError(reading.evaluate(inner)) : undefined;
  return decidedAheadError(reading.evaluate(inner), () => namedError);
}

/** The error an argument decided ahead is: its value's, when the error it names ahead (`namedErrorOf`) is none or the same. */
function decidedAheadError(value: FormulaValue, namedErrorOf: () => SpreadsheetErrorCode | undefined): SpreadsheetErrorCode | undefined {
  if (!isSpreadsheetErrorValue(value)) return undefined;
  const namedError = namedErrorOf();
  return namedError === undefined || namedError === value.code ? value.code : undefined;
}

/** Whether `inner`, not decided ahead, is evaluated ahead for the error it is: a range ending at a value call
 *  (`endsAtValue`) that names no missing sheet, which the call answers first, where it is the call's first draw. */
const drawsToItsError = (inner: string, reading: RangeReading, readsFirst: () => boolean): boolean =>
  reading.endsAtValue?.(inner) === true && namesOnlyKnownSheets(inner, knownSheetOf(reading)) && readsFirst();

const knownSheetOf =
  (reading: RangeReading) =>
  (sheet: string): boolean =>
    reading.sheetNames === undefined || sheetNameMatching(reading.sheetNames, sheet) !== null;

/** How a call reads ahead a range argument it would draw itself (`deferred` tells which, `errorOf` reads one once): only
 *  where a later range place is an error, as the call is then never run and the draw comes in written order. */
export interface DeferredReading {
  readonly deferred: (arg: string) => boolean;
  readonly errorOf: (arg: string) => SpreadsheetErrorCode | undefined;
  /** Whether `arg` is left to the call and not deferred: before it, nothing is read ahead. */
  readonly leftUnread: (arg: string) => boolean;
}

const NOTHING_DEFERRED: DeferredReading = { deferred: () => false, errorOf: () => undefined, leftUnread: () => false };

/** Whether `arg`, at a range place, is a calculation `computedRangeError` leaves to the call: not decided ahead and
 *  naming only known sheets. */
function leftToCall(arg: string, reading: RangeReading): boolean {
  const inner = stripOuterParens(arg.trim()).trim();
  if (inner === "" || errorCodeOf(inner) !== undefined || isSoleReference(inner) || isUnion(arg.trim())) return false;
  return !reading.decidedAhead(inner) && namesOnlyKnownSheets(inner, knownSheetOf(reading));
}

const innerOf = (arg: string): string => stripOuterParens(arg.trim()).trim();

/** The deferred reading of a call's range places through `reading`: a calculation left to the call that `isDrawnTable`
 *  tells is a drawn table, read for the error its whole value (`valueOf`, as LET binds it) is; a table holding errors is
 *  none. */
export const drawnTableReading = (
  reading: RangeReading,
  isDrawnTable: (inner: string) => boolean,
  valueOf: (inner: string) => FormulaValue,
): DeferredReading => ({
  deferred: (arg) => leftToCall(arg, reading) && isDrawnTable(innerOf(arg)),
  leftUnread: (arg) => leftToCall(arg, reading) && !isDrawnTable(innerOf(arg)),
  errorOf: (arg) => {
    const value = valueOf(innerOf(arg));
    return isSpreadsheetErrorValue(value) ? value.code : undefined;
  },
});

/** Whether every argument of the call `name(writtenArgs)` that draws (`draws`) is a drawn table (`isDrawnTable`) at a
 *  range place: only then can its draws be read in written order ahead of the call. A draw anywhere else (a key, a
 *  criterion, a reference call resolved ahead) is refused, though some would be safe, on purpose. */
export function drawsOnlyInRangeTables(
  name: string,
  writtenArgs: readonly string[],
  draws: (text: string) => boolean,
  isDrawnTable: (inner: string) => boolean,
): boolean {
  const places = rangeArgumentPlaces(name, writtenArgs.length);
  return writtenArgs.every((arg, place) => !draws(arg) || (places.includes(place) && isDrawnTable(innerOf(arg))));
}

/** The error a range that is one whatever it draws answers: its value's, or #VALUE! for a range ending at a value. */
const valueRangeError = (value: FormulaValue): SpreadsheetErrorCode => (isSpreadsheetErrorValue(value) ? value.code : VALUE_ERROR.code);

/** The first place whose argument is an error, and that error; later places are not read. */
function firstRangeError(
  places: readonly number[],
  errorAt: (place: number) => SpreadsheetErrorCode | undefined,
): { place: number; code: SpreadsheetErrorCode } | undefined {
  const [place, ...rest] = places;
  if (place === undefined) return undefined;
  const code = errorAt(place);
  return code === undefined ? firstRangeError(rest, errorAt) : { place, code };
}

/**
 * The error a call answers for an error at one of its range places (`rangeErrorOf` tells, the error
 * written there by default): the first error of the arguments read as one value before it (`errorOf`
 * tells), else the error at that place. A range place before it that `deferred` reads is read too, each
 * in written order, the first error answering.
 */
export function errorAtRangeArgument(
  name: string,
  args: readonly string[],
  errorOf: (arg: string) => SpreadsheetErrorCode | undefined,
  rangeErrorOf: (arg: string, place: number) => SpreadsheetErrorCode | undefined = loneWrittenError,
  deferred: DeferredReading = NOTHING_DEFERRED,
): SpreadsheetErrorCode | undefined {
  const places = rangeArgumentPlaces(name, args.length);
  const found = firstRangeError(places, (place) => rangeErrorOf(args[place] ?? "", place));
  if (found === undefined) return undefined;
  const before = places.filter((place) => place < found.place);
  const readFirst = before.some((place) => deferred.leftUnread(args[place] ?? "")) ? [] : before.filter((place) => deferred.deferred(args[place] ?? ""));
  if (readFirst.length > 0) return errorInWrittenOrder(name, args.slice(0, found.place), { places, readFirst, errorOf, deferred }) ?? found.code;
  const earlier = earlierValueArguments(name, args, places, found.place);
  return earlier.map(errorOf).find((code) => code !== undefined) ?? found.code;
}

/** How the arguments before a range place's error are read in written order. */
interface OrderedReads {
  readonly places: readonly number[];
  readonly readFirst: readonly number[];
  readonly errorOf: (arg: string) => SpreadsheetErrorCode | undefined;
  readonly deferred: DeferredReading;
}

/** The first error of `before`, read in written order: a deferred range place through `deferred`, an argument read as
 *  one value (none for a criteria function) through `errorOf`; later ones are not read. */
function errorInWrittenOrder(name: string, before: readonly string[], reads: OrderedReads): SpreadsheetErrorCode | undefined {
  const passesErrorOn = (place: number): boolean => !reads.places.includes(place) && !CRITERIA_FUNCTIONS.has(name.toUpperCase());
  const readAt = (arg: string, place: number): SpreadsheetErrorCode | undefined => {
    if (reads.readFirst.includes(place)) return reads.deferred.errorOf(arg);
    return passesErrorOn(place) ? reads.errorOf(arg) : undefined;
  };
  return before.reduce<SpreadsheetErrorCode | undefined>((code, arg, place) => code ?? readAt(arg, place), undefined);
}

/** The error of the first argument before `place` the call reads as one value and passes an error of on (`errorOf`). */
export function earlierValueError(
  name: string,
  args: readonly string[],
  place: number,
  errorOf: (arg: string) => SpreadsheetErrorCode | undefined,
): SpreadsheetErrorCode | undefined {
  const earlier = earlierValueArguments(name, args, rangeArgumentPlaces(name, args.length), place);
  const failing = earlier.find((arg) => errorOf(arg) !== undefined);
  return failing === undefined ? undefined : errorOf(failing);
}

/** Whether the argument at `place` is the first a call reads that may draw: every argument before it is decided ahead
 *  (`decidedAhead`) and none read as one value before it is an error (`errorOf`), which the call would answer first;
 *  each of those is one `readsAhead` lets be evaluated ahead of the call. */
export function readsFirstAt(
  name: string,
  args: readonly string[],
  place: number,
  decidedAhead: (arg: string) => boolean,
  errorOf: (arg: string) => SpreadsheetErrorCode | undefined,
  readsAhead: (arg: string) => boolean = () => true,
): boolean {
  if (!args.slice(0, place).every(decidedAhead)) return false;
  const places = rangeArgumentPlaces(name, args.length);
  return earlierValueArguments(name, args, places, place).every((arg) => readsAhead(arg) && errorOf(arg) === undefined);
}
