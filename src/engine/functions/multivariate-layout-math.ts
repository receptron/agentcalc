/**
 * The shapes the multivariate functions read and spill: density points from x, rows paired across X and Y,
 * observations split by group, and the tests' name-value columns. Pure.
 */

import { isSpreadsheetErrorValue, NA_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { longData } from "./long-data-math";
import type { Matrix } from "./matrix-math";
import type { ChiSquareTest, HotellingTest } from "./multivariate-tests-math";

type Read<T> = T | SpreadsheetError;

/** The points of x for a centre of k numbers and a k × k covariance: x's rows when it is k wide, or x
 *  itself as one point when it is a column of k. Sizes that do not fit are #VALUE!. */
export function densityPoints(x: Matrix, centre: Matrix, covariance: Matrix): Read<number[][]> {
  const values = centre.flat();
  const k = values.length;
  const fits = (centre.length === 1 || (centre[0]?.length ?? 0) === 1) && covariance.length === k && covariance.every((row) => row.length === k);
  if (!fits) return VALUE_ERROR;
  if ((x[0]?.length ?? 0) === k) return x;
  return x.every((row) => row.length === 1) && x.length === k ? [x.flat()] : VALUE_ERROR;
}

/** One density per row, a column; or the refusal. */
export const densityColumn = (densities: Read<number[]>): Read<CellArray> =>
  isSpreadsheetErrorValue(densities) ? densities : densities.map((density) => [density]);

/** X's and Y's rows side by side, a row with a blank in either left out; X and Y of different shapes are #N/A. */
export function pairedRows(x: readonly CellValue[][], y: readonly CellValue[][]): Read<{ x: number[][]; y: number[][] }> {
  const width = x[0]?.length ?? 0;
  if (x.length !== y.length || (y[0]?.length ?? 0) !== width) return NA_ERROR;
  const data = longData(
    x.map((row, at) => [...row, ...(y[at] ?? [])]),
    [],
  );
  if (isSpreadsheetErrorValue(data)) return data;
  return { x: data.numbers.map((row) => row.slice(0, width)), y: data.numbers.map((row) => row.slice(width)) };
}

/** Each group's rows, groups numbered 0 to count − 1. */
export function groupedRows(rows: readonly number[][], codes: readonly number[], count: number): number[][][] {
  const groups: number[][][] = Array.from({ length: count }, () => []);
  rows.forEach((row, at) => groups[codes[at] ?? 0]?.push(row));
  return groups;
}

/** HOTELLING.TEST's answer, names beside values. */
export const hotellingTable = (test: Read<HotellingTest>): Read<CellArray> =>
  isSpreadsheetErrorValue(test)
    ? test
    : [
        ["T2", test.t2],
        ["F", test.f],
        ["df1", test.df1],
        ["df2", test.df2],
        ["pvalue", test.pvalue],
      ];

/** BOXM.TEST's or MAUCHLY.TEST's answer, names beside values (W first when there is one). */
export function chiSquareTable(test: Read<ChiSquareTest>): Read<CellArray> {
  if (isSpreadsheetErrorValue(test)) return test;
  const rows: CellArray = [
    ["chisq", test.chisq],
    ["df", test.df],
    ["pvalue", test.pvalue],
  ];
  return test.w === undefined ? rows : [["W", test.w], ...rows];
}
