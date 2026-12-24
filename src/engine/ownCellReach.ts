/**
 * Whether a TAKE or DROP slice may be handed over as the reference it keeps, read from its text alone: a slice cut from
 * a range holding the formula's own cell is calculated from that cell, which is the formula's own loop. Pure.
 */
import type { CellCoordinates } from "./cellCoordinates";
import { rangeOrCellArea } from "./formulaRefs";
import { splitSheetReference } from "./sheetReference";
import { stripOuterParens } from "./outerParens";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { parseFunctionArgs } from "./expressionText";
import { isSoleReference } from "./spillCandidate";
import { isUnion } from "./referenceAreas";

/** Where a formula is being calculated: its cell and its sheet, either unknown outside a sheet. */
export interface OwnCell {
  cell: CellCoordinates | undefined;
  sheet: string | undefined;
}

/** Whether `reference` (a cell or range, perhaps on a named sheet) holds `own`'s cell; an unknown cell is never held,
 *  and a named sheet beside an unknown own sheet counts as held, so the reach is never missed. */
export function reachesOwnCell(reference: string, { cell, sheet }: OwnCell): boolean {
  const qualified = splitSheetReference(reference.trim());
  const area = rangeOrCellArea(qualified?.ref ?? reference);
  if (!area || !cell) return false;
  if (qualified && qualified.sheetName.toUpperCase() !== sheet?.toUpperCase()) return sheet === undefined;
  return cell.row >= area.firstRow && cell.row <= area.lastRow && cell.col >= area.firstCol && cell.col <= area.lastCol;
}

const SLICE_CALL = /^(?:TAKE|DROP)\s*\(/i;
const SLICE_WITHIN = /(?<![\w.$])(?:TAKE|DROP)\s*\(/i;

/** Whether `text` is one TAKE or DROP call that may be handed over as the reference it keeps, read from its text
 *  alone: it cuts from a range written out that does not hold `own`'s cell, and no count slices again, so the counts
 *  are calculated once whatever the nesting. Anything else is read as main reads it. */
export function slicesWrittenRange(text: string, own: OwnCell): boolean {
  const call = stripOuterParens(text.trim()).trim();
  const open = call.indexOf("(");
  if (!SLICE_CALL.test(call) || closingBracket(blankedLiterals(call), open) !== call.length - 1) return false;
  const [source = "", ...counts] = parseFunctionArgs(call.slice(open + 1, -1)).map((arg) => arg.trim());
  if (!isSoleReference(source) || isUnion(source) || reachesOwnCell(source, own)) return false;
  return counts.every((count) => !SLICE_WITHIN.test(blankedLiterals(count)));
}
