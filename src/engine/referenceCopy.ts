/**
 * A formula as Excel writes it when the cell is copied (filled, pasted) `rows` down and `columns` right:
 * each relative row and column moves by that much, a `$` part stays, and a reference with a part moved
 * off the grid becomes `#REF!`, its sheet prefix kept. Every sheet's references move, a 3-D one
 * included, as is another workbook's (`[1]Data!A1`). Text in quotes and a table's columns are left alone. Pure.
 */

import { EXCEL_COLUMNS, EXCEL_ROWS } from "./excelGrid";
import type { AxisPart, FormulaReference, ReferenceEnd } from "./formulaReferenceSpans";
import { endText, lostReferenceText, withReferencesRewritten } from "./referenceRewrite";

/** How far a copy goes: rows down and columns right, negative for up and left. */
export interface CopyOffset {
  rows: number;
  columns: number;
}

/** The part moved by `offset` unless it is absolute; null when that leaves the grid's `1..last`. */
function movedPart(part: AxisPart | undefined, offset: number, last: number): AxisPart | undefined | null {
  if (part === undefined || part.absolute) return part;
  const index = part.index + offset;
  return index >= 1 && index <= last ? { ...part, index } : null;
}

/** The end moved by `offset`; null when a part of it leaves the grid. */
function movedEnd(end: ReferenceEnd, offset: CopyOffset): ReferenceEnd | null {
  const column = movedPart(end.atom.column, offset.columns, EXCEL_COLUMNS);
  const row = movedPart(end.atom.row, offset.rows, EXCEL_ROWS);
  if (column === null || row === null) return null;
  return { ...end, atom: { ...(column && { column }), ...(row && { row }) } };
}

/** The reference's text at the copy's place. */
function copiedReference(reference: FormulaReference, offset: CopyOffset): string {
  const start = movedEnd(reference.start, offset);
  const end = reference.end === null ? null : movedEnd(reference.end, offset);
  if (start === null || (reference.end !== null && end === null)) return lostReferenceText(reference);
  return end === null ? endText(start) : `${endText(start)}${reference.separator}${endText(end)}`;
}

/** `formula` (with or without its `=`) as written in a cell `offset` away from the one it was copied from. */
export function copiedFormula(formula: string, offset: CopyOffset): string {
  if (offset.rows === 0 && offset.columns === 0) return formula;
  return withReferencesRewritten(formula, (reference) => copiedReference(reference, offset), true);
}
