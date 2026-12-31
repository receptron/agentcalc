/**
 * A cell's whole formula answering a table that cannot spill from the cell (`=1+B2:D1048576`): the
 * sheet is asked from the table's shape first (EvaluatorContext.refusesTable), and when it refuses,
 * the formula answers #SPILL! without building the table. A table holding more places than the engine
 * lays out (layoutRefusal.ts) is refused the same way, with #NUM!. What building it would have read is read
 * then — its first element, which reads every other reference the formula makes, and the cells of
 * its ranges inside the sheet — so the loops and spills they reach are found as before; the blank
 * cells past the sheet are not visited.
 */
import type { EvaluatorContext } from "./evaluatorContext";
import type { TableShape } from "./arrayExpression";
import { isFormulaError } from "./formulaError";
import { parseRangeBounds } from "./formulaRefs";
import { isAreaOnExcelGrid } from "./excelGrid";
import { LAYOUT_REFUSAL, refusesTable } from "./layoutRefusal";
import { noteLayoutRefusal } from "./layoutRefusalsMet";
import { SPILL_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

/** What asking the sheet for room, and reading a range's cells inside it, needs. */
type SpillRoomContext = Pick<EvaluatorContext, "refusesTable" | "getFilledRangeValues">;

/** A range's cells inside the sheet read, a failure left to the element that would have met it. */
function readInsideSheet(range: string, context: SpillRoomContext): void {
  try {
    context.getFilledRangeValues?.(range);
  } catch (failure) {
    if (!isFormulaError(failure)) throw failure;
  }
}

/** The refusal of a table of `shape` over `ranges`: #SPILL! when the cell's whole formula cannot spill it, else #NUM!
 *  when it is too large to lay out, else null. `evaluateFirst` evaluates its first element. */
export function refusedTableAnswer(
  shape: TableShape,
  ranges: readonly string[],
  evaluateFirst: () => void,
  context: SpillRoomContext,
): SpreadsheetError | null {
  const refusal = tableRefusal(shape, context);
  if (refusal === null) return null;
  evaluateFirst();
  ranges.forEach((range) => readInsideSheet(range, context));
  return refusal;
}

const tableRefusal = (shape: TableShape, context: SpillRoomContext): SpreadsheetError | null => {
  if (context.refusesTable?.(shape) === true) return SPILL_ERROR;
  if (!refusesTable(shape)) return null;
  noteLayoutRefusal();
  return LAYOUT_REFUSAL;
};

/** A table a function builds itself, refused as `refusedTableAnswer` refuses it only when it is too large to lay out: a
 *  table that fits is left to the sheet as before. */
export const refusedOversizedTable = (
  shape: TableShape,
  ranges: readonly string[],
  evaluateFirst: () => void,
  context: SpillRoomContext,
): SpreadsheetError | null => (refusesTable(shape) ? refusedTableAnswer(shape, ranges, evaluateFirst, context) : null);

/** The shape of a range on the sheet, or null for anything else. */
export function rangeShape(range: string): TableShape | null {
  const bounds = parseRangeBounds(range.trim());
  if (!bounds || !isAreaOnExcelGrid(bounds)) return null;
  return { rows: Math.abs(bounds.endRow - bounds.startRow) + 1, columns: Math.abs(bounds.endCol - bounds.startCol) + 1 };
}

/** The shape turned a quarter: its rows become columns (TRANSPOSE). */
export const transposedShape = ({ rows, columns }: TableShape): TableShape => ({ rows: columns, columns: rows });

/** Whether the cell's whole formula, a table of `range`'s cells (as `shapeOf` lays them out), cannot
 *  spill from the cell. Reading the range then fails as answering it would (#REF! for a sheet that
 *  does not exist). */
export function refusesRangeAnswer(range: string, context: SpillRoomContext, shapeOf = (shape: TableShape): TableShape => shape): boolean {
  const shape = context.refusesTable ? rangeShape(range) : null;
  if (!shape || context.refusesTable?.(shapeOf(shape)) !== true) return false;
  context.getFilledRangeValues?.(range);
  return true;
}
