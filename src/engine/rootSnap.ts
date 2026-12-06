/**
 * A formula's answer with its outermost `+`/`-` snapped as Excel snaps it (cancellationSnap.ts): each number
 * against the matching value of that operator's left operand, element by element for a table. Pure.
 */

import { cancellationSnapped, mayBeCancelled } from "./cancellationSnap";
import { isCellArray } from "./cellArray";
import type { CellValue, FormulaValue } from "./types";

/** The left operand's value meeting the answer's cell at `row`, `column`: a single value everywhere, a
 *  row or column stretched along the side it is one cell wide; undefined past its edge. */
function leftValueAt(left: FormulaValue, row: number, column: number): CellValue | undefined {
  if (!isCellArray(left)) return left;
  const cells = left.length === 1 ? left[0] : left[row];
  return cells?.length === 1 ? cells[0] : cells?.[column];
}

function snappedCell(value: CellValue, left: CellValue | undefined): CellValue {
  return typeof value === "number" && typeof left === "number" ? cancellationSnapped(left, value) : value;
}

/** Whether any number of `answer` could be snapped, so its left operand is worth calculating. */
export const mayBeSnapped = (answer: FormulaValue): boolean =>
  (isCellArray(answer) ? answer.flat() : [answer]).some((value) => typeof value === "number" && mayBeCancelled(value));

/** `answer` with each number snapped against the left operand's value where they meet. */
export function rootSnapped(answer: FormulaValue, left: FormulaValue): FormulaValue {
  if (!isCellArray(answer)) return isCellArray(left) && left.flat().length !== 1 ? answer : snappedCell(answer, leftValueAt(left, 0, 0));
  return answer.map((cells, row) => cells.map((value, column) => snappedCell(value, leftValueAt(left, row, column))));
}
