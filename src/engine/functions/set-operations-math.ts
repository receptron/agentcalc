/**
 * SETUNION, SETINTERSECT and SETDIFF: numpy's `union1d`, `intersect1d` and `setdiff1d` over two
 * lists, each value once. Values compare as XMATCH and UNIQUE compare them (text without regard to
 * case, a number only by value, never a number with a text); the first spelling met is kept. Pure.
 */

import { CALC_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { cellIdentity, compareForSort } from "./array-functions-math";

export const SET_OPERATIONS = ["union", "intersect", "diff"] as const;
export type SetOperation = (typeof SET_OPERATIONS)[number];

const ASCENDING = 1;

/** Each value once, in the order first met. */
const distinct = (values: readonly CellValue[]): CellValue[] => [
  ...values
    .reduce(
      (byIdentity, value) => (byIdentity.has(cellIdentity(value)) ? byIdentity : byIdentity.set(cellIdentity(value), value)),
      new Map<string, CellValue>(),
    )
    .values(),
];

/** The operation's values in the order first met: a's then b's for the union, a's for the others. */
function combined(a: readonly CellValue[], b: readonly CellValue[], operation: SetOperation): CellValue[] {
  if (operation === "union") return distinct([...a, ...b]);
  const inB = new Set(b.map(cellIdentity));
  return distinct(a).filter((value) => inB.has(cellIdentity(value)) === (operation === "intersect"));
}

/** The operation's values as a column, sorted as SORT sorts them or in the order first met; none is #CALC!. */
export function setColumn(a: readonly CellValue[], b: readonly CellValue[], operation: SetOperation, sorted: boolean): CellArray | SpreadsheetError {
  const values = combined(a, b, operation);
  if (values.length === 0) return CALC_ERROR;
  const ordered = sorted ? values.toSorted((left, right) => compareForSort(left, right, ASCENDING)) : values;
  return ordered.map((value) => [value]);
}
