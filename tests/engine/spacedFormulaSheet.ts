// A sheet of a few data rows with formulas written below them in one column, far enough apart for any of
// them to spill, for the generated checks that compare formulas over the same data.

import { calculateSheet } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import type { Random } from "./seededRandom.ts";

export type Written = string | number | boolean;

type Write = (row: number, col: number, written: Written) => void;

const FORMULA_COLUMN = 9;
const FORMULA_SPACING = 7;
const EMPTY: Written = "";

/** `items` in an order `random` chooses. */
export const shuffled = (random: Random, items: readonly number[]): number[] =>
  items.reduce<number[]>((order, item) => {
    const at = Math.floor(random() * (order.length + 1));
    return [...order.slice(0, at), item, ...order.slice(at)];
  }, []);

/** The sheet with `dataRows` rows written by `fill` and `formulas` below them, calculated: what the cell `down`
 *  rows below the formula numbered `index` answers. */
export function calculatedBelowData(dataRows: number, fill: (write: Write) => void, formulas: readonly string[]): (index: number, down: number) => CellValue {
  const height = dataRows + formulas.length * FORMULA_SPACING;
  const data = Array.from({ length: height }, () => Array.from({ length: FORMULA_COLUMN + 1 }, () => ({ v: EMPTY })));
  const write: Write = (row, col, written) => {
    const cell = data[row]?.[col];
    if (cell) cell.v = written;
  };
  fill(write);
  formulas.forEach((formula, index) => write(dataRows + index * FORMULA_SPACING, FORMULA_COLUMN, formula));
  const calculated = calculateSheet({ name: "S", data }, undefined, { skipFormatting: true }).data;
  return (index, down) => calculated[dataRows + index * FORMULA_SPACING + down]?.[FORMULA_COLUMN] ?? "";
}
