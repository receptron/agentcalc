/**
 * The arguments DIST.FIT, KS.1SAMP and the one-sample KS.TEST read: a sample, a distribution named as
 * scipy names it, and optional numbers. The rules they feed live in distribution-fit-math.ts.
 */

import { blankAwareRangeReader, requiredArg, type FunctionContext } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { areValidParameters, calledParameters, FIT_FAMILIES, parameterNames, type FamilyParameters, type FitFamily } from "./distribution-fit-families";
import { testAgainst } from "./distribution-fit-math";
import type { KsResult } from "./ks-one-sample-math";
import { referenceBounds } from "./reference-math";
import { rangeNumbers } from "./statistical";
import { cellGrid, isLeftOut, type Read } from "./table-args";
import { wordArg } from "./wordArg";
import { pairSide, valuesOf } from "./pairSides";

const [SAMPLE_AT, FAMILY_AT] = [0, 1];
/** Where KS.1SAMP and the one-sample KS.TEST take scipy's parameters. */
export const PARAMETERS_AT = 2;

/** The numbers among an argument's cells (a range, an array, or a reference too large to lay out's stored cells), or
 *  the first error among them. */
function numbersAt(args: string[], context: FunctionContext, at: number): Read<number[]> {
  const cells = valuesOf(pairSide(requiredArg(context, args, at), context, blankAwareRangeReader(context)));
  return cells.find(isSpreadsheetErrorValue) ?? rangeNumbers(cells);
}

/** The sample: the numbers of the first argument, text, logicals and blanks skipped. */
const sampleArg = (args: string[], context: FunctionContext): Read<number[]> => numbersAt(args, context, SAMPLE_AT);

/** The distribution at `at`: one of scipy's names in any case; anything else, or nothing, is #VALUE!. */
export const familyArg = (args: string[], context: FunctionContext, at = FAMILY_AT): Read<FitFamily> =>
  isLeftOut(args, at) ? VALUE_ERROR : wordArg(args, context, at, FIT_FAMILIES, "norm");

/** The sample, then the distribution: the first error in that order is the answer. */
export function sampleAndFamily(args: string[], context: FunctionContext): Read<{ values: number[]; family: FitFamily }> {
  const values = sampleArg(args, context);
  if (isSpreadsheetErrorValue(values)) return values;
  const family = familyArg(args, context);
  return isSpreadsheetErrorValue(family) ? family : { values, family };
}

/** The cells of an argument in reading order: a range, an array, or one value as one cell; none when it is left out. */
const cellsAt = (args: string[], context: FunctionContext, at: number): CellValue[] => (isLeftOut(args, at) ? [] : cellGrid(args, context, at).flat());

/** A positional tuple: every cell a number, the first error cell the answer, anything else #VALUE!. */
function positionalTuple(cells: CellValue[]): Read<number[]> {
  const error = cells.find(isSpreadsheetErrorValue);
  if (error !== undefined) return error;
  const numbers = cells.filter((cell): cell is number => typeof cell === "number");
  return numbers.length === cells.length ? numbers : VALUE_ERROR;
}

/** scipy's parameter tuple at `at`, or null when left out. Positions matter, so every cell must be a
 *  number: the first error cell is the answer, and text, a logical or a blank is #VALUE!. */
export const parametersArg = (args: string[], context: FunctionContext, at: number): Read<number[] | null> =>
  isLeftOut(args, at) ? null : positionalTuple(cellsAt(args, context, at));

/** The tuple named in a two-column spill such as DIST.FIT's (each name followed by its value, in
 *  reading order): the first error cell is the answer, as in a positional tuple, and #VALUE! when one of
 *  the family's names has no number after it. */
function namedTuple(cells: CellValue[], family: FitFamily): Read<number[]> {
  const failed = cells.find(isSpreadsheetErrorValue);
  if (failed !== undefined && isSpreadsheetErrorValue(failed)) return failed;
  const lowered = cells.map((cell) => (typeof cell === "string" ? cell.toLowerCase() : cell));
  const valueAfter = (name: string) => (lowered.includes(name) ? lowered[lowered.indexOf(name) + 1] : undefined);
  const tuple = parameterNames(family).map(valueAfter);
  return tuple.every((value): value is number => typeof value === "number") ? tuple : VALUE_ERROR;
}

/** DIST's parameters at `at`: scipy's positional tuple (loc and scale may be left off), or a spill
 *  naming them; left out, loc 0 and scale 1. Too few or too many numbers is #VALUE!, and parameters
 *  scipy refuses (a scale or shape that is not positive) #NUM!. */
export function calledParametersArg(args: string[], context: FunctionContext, at: number, family: FitFamily): Read<FamilyParameters> {
  const cells = cellsAt(args, context, at);
  const tuple = cells.some((cell) => typeof cell === "string") ? namedTuple(cells, family) : positionalTuple(cells);
  if (isSpreadsheetErrorValue(tuple)) return tuple;
  const parameters = calledParameters(family, tuple);
  if (parameters === null) return VALUE_ERROR;
  return areValidParameters(family, parameters) ? parameters : NUM_ERROR;
}

/** The distribution KS.TEST's second argument names, or null when it is a sample: a reference to more
 *  than one cell is always a sample, and anything else names a distribution only as text spelling one. */
export function namedFamily(args: string[], context: FunctionContext): FitFamily | null {
  const bounds = referenceBounds(args[FAMILY_AT] ?? "");
  if (bounds !== null && (bounds.endRow > bounds.startRow || bounds.endCol > bounds.startCol)) return null;
  const value = context.evaluateFormula(requiredArg(context, args, FAMILY_AT));
  return typeof value === "string" ? (FIT_FAMILIES.find((family) => family === value.toLowerCase()) ?? null) : null;
}

/** The one-sample test of the first argument against `family` at the parameters in the third, or at its fit. */
export function oneSampleTest(args: string[], context: FunctionContext, family: FitFamily): Read<KsResult> {
  const values = sampleArg(args, context);
  if (isSpreadsheetErrorValue(values)) return values;
  const tuple = parametersArg(args, context, PARAMETERS_AT);
  return isSpreadsheetErrorValue(tuple) ? tuple : testAgainst(values, family, tuple);
}
