/**
 * The arguments DIST.FIT, KS.1SAMP and the one-sample KS.TEST read: a sample, a distribution named as
 * scipy names it, and optional numbers. The rules they feed live in distribution-fit-math.ts.
 */

import { blankAwareRangeReader, requiredArg, type FunctionContext } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { FIT_FAMILIES, type FitFamily } from "./distribution-fit-families";
import { testAgainst } from "./distribution-fit-math";
import type { KsResult } from "./ks-one-sample-math";
import { referenceBounds } from "./reference-math";
import { rangeNumbers } from "./statistical";
import { isLeftOut, type Read } from "./table-args";
import { wordArg } from "./wordArg";

const [SAMPLE_AT, FAMILY_AT] = [0, 1];
/** Where KS.1SAMP and the one-sample KS.TEST take scipy's parameters. */
export const PARAMETERS_AT = 2;

/** The numbers among an argument's cells (a range or an array), or the first error among them. */
function numbersAt(args: string[], context: FunctionContext, at: number): Read<number[]> {
  const cells: CellValue[] = blankAwareRangeReader(context)(requiredArg(context, args, at));
  return cells.find(isSpreadsheetErrorValue) ?? rangeNumbers(cells);
}

/** The sample: the numbers of the first argument, text, logicals and blanks skipped. */
export const sampleArg = (args: string[], context: FunctionContext): Read<number[]> => numbersAt(args, context, SAMPLE_AT);

/** The distribution: one of scipy's names in any case; anything else, or nothing, is #VALUE!. */
export const familyArg = (args: string[], context: FunctionContext): Read<FitFamily> =>
  isLeftOut(args, FAMILY_AT) ? VALUE_ERROR : wordArg(args, context, FAMILY_AT, FIT_FAMILIES, "norm");

/** The sample, then the distribution: the first error in that order is the answer. */
export function sampleAndFamily(args: string[], context: FunctionContext): Read<{ values: number[]; family: FitFamily }> {
  const values = sampleArg(args, context);
  if (isSpreadsheetErrorValue(values)) return values;
  const family = familyArg(args, context);
  return isSpreadsheetErrorValue(family) ? family : { values, family };
}

/** The numbers at `at`, or null when the argument is left out. */
export const optionalNumbers = (args: string[], context: FunctionContext, at: number): Read<number[] | null> =>
  isLeftOut(args, at) ? null : numbersAt(args, context, at);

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
  const tuple = optionalNumbers(args, context, PARAMETERS_AT);
  return isSpreadsheetErrorValue(tuple) ? tuple : testAgainst(values, family, tuple);
}
