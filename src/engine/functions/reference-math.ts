/**
 * Where a reference written as a function argument points: `A5`, `$B$3`, `Data!C2:D9`.
 */

import { parseRangeBounds, type RangeBounds } from "../formulaRefs";
import type { CellArray } from "../types";
import { parseFunctionArgs } from "../expressionText";
import { stripOuterParens } from "../condition";

/** The bounds of a cell or range reference, or null when the argument is not one. A single cell
 *  is read as the one-cell range it is, so `ROW(A5)` and `ROW(A5:A9)` share one parse. */
export function referenceBounds(arg: string): RangeBounds | null {
  const reference = stripOuterParens(arg.trim()).trim();
  if (reference.includes(":")) return parseRangeBounds(reference);
  const cell = reference.slice(reference.lastIndexOf("!") + 1);
  return parseRangeBounds(`${reference}:${cell}`);
}

/** ROW's or COLUMN's answer for a reference: the number of its one row or column, or, spanning
 *  several, each number in turn — a column of row numbers, a row of column numbers. */
export function positionsOf(bounds: RangeBounds, axis: "row" | "column"): number | CellArray {
  const [first, last] = axis === "row" ? [bounds.startRow, bounds.endRow] : [bounds.startCol + 1, bounds.endCol + 1];
  const numbers = Array.from({ length: last - first + 1 }, (_, offset) => first + offset);
  if (numbers.length === 1) return first;
  return axis === "row" ? numbers.map((number) => [number]) : [numbers];
}

/** Whether a ROW or COLUMN call names a reference spanning several rows or columns, so answers a table. */
export function spansSeveral(call: string, axis: "row" | "column"): boolean {
  const [reference] = parseFunctionArgs(call.slice(call.indexOf("(") + 1, call.lastIndexOf(")")));
  const bounds = reference === undefined ? null : referenceBounds(reference);
  if (bounds === null) return false;
  return axis === "row" ? bounds.endRow > bounds.startRow : bounds.endCol > bounds.startCol;
}
