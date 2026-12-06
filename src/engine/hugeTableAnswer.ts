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

/** Whether the cell's whole formula, a range answered as a table, cannot spill from the cell. Reading
 *  it then fails as answering it would (#REF! for a sheet that does not exist). */
export function refusesRangeAnswer(range: string, context: EvaluatorContext): boolean {
  const bounds = parseRangeBounds(range);
  if (!context.refusesTable || !bounds || !isAreaOnExcelGrid(bounds)) return false;
  const shape = { rows: Math.abs(bounds.endRow - bounds.startRow) + 1, columns: Math.abs(bounds.endCol - bounds.startCol) + 1 };
  if (!context.refusesTable(shape)) return false;
  context.getFilledRangeValues?.(range);
  return true;
}
