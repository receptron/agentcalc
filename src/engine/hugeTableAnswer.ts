/**
 * A cell's whole formula answering a table that cannot spill from the cell (`=1+B2:D1048576`): the
 * sheet is asked from the table's shape first (EvaluatorContext.refusesTable), and when it refuses,
 * the formula answers #SPILL! without building the table. What building it would have read is read
 * then — its first element, which reads every other reference the formula makes, and the cells of
 * its ranges inside the sheet — so the loops and spills they reach are found as before; the blank
 * cells past the sheet are not visited.
 */
import type { EvaluatorContext } from "./evaluatorContext";
import type { TableShape } from "./arrayExpression";
import { isFormulaError } from "./formulaError";
import { parseRangeBounds } from "./formulaRefs";
import { isAreaOnExcelGrid } from "./excelGrid";
import { refusesTable } from "./layoutRefusal";

/** A range's cells inside the sheet read, a failure left to the element that would have met it. */
function readInsideSheet(range: string, context: EvaluatorContext): void {
  try {
    context.getFilledRangeValues?.(range);
  } catch (failure) {
    if (!isFormulaError(failure)) throw failure;
  }
}

/** Whether a table of `shape` over `ranges`, answered by the cell's whole formula, cannot spill;
 *  `evaluateFirst` evaluates its first element. */
export function refusesTableAnswer(shape: TableShape, ranges: readonly string[], evaluateFirst: () => void, context: EvaluatorContext): boolean {
  if (context.refusesTable?.(shape) !== true) return false;
  evaluateFirst();
  ranges.forEach((range) => readInsideSheet(range, context));
  return true;
}

/** What asking the sheet for room, and reading a range's cells inside it, needs. */
type SpillRoomContext = Pick<EvaluatorContext, "refusesTable" | "getFilledRangeValues">;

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

/** Whether a table of `shape` over `ranges` holds more places than the engine lays out (layoutRefusal.ts). Each range's
 *  cells inside the sheet are read first, so a loop through the cell is found and a missing sheet answers its #REF!. */
export function refusesLayingOut(shape: TableShape, ranges: readonly string[], context: Pick<EvaluatorContext, "getFilledRangeValues">): boolean {
  if (!refusesTable(shape)) return false;
  ranges.forEach((range) => context.getFilledRangeValues?.(range));
  return true;
}
