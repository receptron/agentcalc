/**
 * The arguments a function reads as a range, and the error written in one of them.
 *
 * `=COUNTIF(#VALUE!,1)` answers `#VALUE!` in Excel: an error where a range is read is the call's
 * answer. The engine also writes errors there itself, `#REF!` for a range whose ends name
 * different sheets and `#VALUE!` for a reference across sheets a function does not take.
 */

import { loneWrittenError } from "./errorLiterals";
import type { SpreadsheetErrorCode } from "./spreadsheet-errors";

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
  XLOOKUP: fixed(1, 2),
  LOOKUP: fixed(1, 2),
  INDEX: fixed(0),
  OFFSET: fixed(0),
  ROWS: fixed(0),
  COLUMNS: fixed(0),
  ROW: fixed(0),
  COLUMN: fixed(0),
  COUNTBLANK: fixed(0),
};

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

/**
 * The error a call answers for an error written at one of its range places: the first error of
 * the arguments read as one value before it (`errorOf` tells), else the error written there.
 */
export function errorAtRangeArgument(
  name: string,
  args: readonly string[],
  errorOf: (arg: string) => SpreadsheetErrorCode | undefined,
): SpreadsheetErrorCode | undefined {
  const places = rangeArgumentPlaces(name, args.length);
  const first = places.find((place) => loneWrittenError(args[place] ?? "") !== undefined);
  if (first === undefined) return undefined;
  const earlier = earlierValueArguments(name, args, places, first)
    .map(errorOf)
    .find((code) => code !== undefined);
  return earlier ?? loneWrittenError(args[first] ?? "");
}
