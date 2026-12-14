/**
 * ISBETWEEN and AVERAGE.WEIGHTED, from Google Sheets: the rules over values already read.
 */

import { errorCodeOf, spreadsheetError, DIV_ZERO_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { isRangeNumber } from "../numericCoercion";
import type { CellValue } from "../types";

export interface Bounds {
  lower: number;
  upper: number;
  lowerInclusive: boolean;
  upperInclusive: boolean;
}

/** Whether `value` lies between the bounds, each end counted or not. Bounds the wrong way round hold nothing. */
export function isBetween(value: number, bounds: Bounds): boolean {
  const aboveLower = bounds.lowerInclusive ? value >= bounds.lower : value > bounds.lower;
  const belowUpper = bounds.upperInclusive ? value <= bounds.upper : value < bounds.upper;
  return aboveLower && belowUpper;
}

export interface Weighted {
  value: number;
  weight: number;
}

/** A table as a range reads it, a blank cell as null. */
export type ReadTable = readonly (readonly (CellValue | null)[])[];

export const firstError = (cells: readonly (CellValue | null)[]): SpreadsheetError | null => {
  const code = cells.map(errorCodeOf).find((found) => found !== null);
  return code === undefined || code === null ? null : spreadsheetError(code);
};

export const sameShape = (left: ReadTable, right: ReadTable): boolean =>
  left.length === right.length && left.every((row, index) => row.length === (right[index]?.length ?? -1));

/** The value–weight pairs of two tables of one shape, cell by cell; a pair where either cell is not a
 *  number (text, a blank, a logical value) is left out. A different shape is #VALUE!, an error cell its error. */
export function weightedPairs(values: ReadTable, weights: ReadTable): Weighted[] | SpreadsheetError {
  if (!sameShape(values, weights)) return VALUE_ERROR;
  const error = firstError([...values.flat(), ...weights.flat()]);
  if (error !== null) return error;
  return values.flat().flatMap((value, index): Weighted[] => {
    const weight = weights.flat()[index];
    return isRangeNumber(value) && weight !== undefined && isRangeNumber(weight) ? [{ value: Number(value), weight: Number(weight) }] : [];
  });
}

/** The weighted average: a negative weight is #NUM!, and weights adding to 0 (or none at all) #DIV/0!. */
export function weightedAverage(pairs: readonly Weighted[]): number | SpreadsheetError {
  if (pairs.some((pair) => pair.weight < 0)) return NUM_ERROR;
  const totalWeight = pairs.reduce((sum, pair) => sum + pair.weight, 0);
  if (totalWeight === 0) return DIV_ZERO_ERROR;
  return pairs.reduce((sum, pair) => sum + pair.value * pair.weight, 0) / totalWeight;
}
