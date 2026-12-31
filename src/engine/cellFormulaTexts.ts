/**
 * The texts of the cell formula under evaluation, as written and as evaluated, for rules that must see the whole formula
 * (operandAlone.ts). Kept beside drawingOffsetBase.ts's depth: an entry belongs to the cell formula open at its depth, and
 * one left by a cell that has ended is dropped when another opens or is read, so no frame or finally is added per cell.
 */
import { cellFormulaDepth } from "./drawingOffsetBase";

const cells: { depth: number; texts: readonly string[] }[] = [];

/** Records `texts` for the cell formula `enterCellFormula` has just begun. */
export function enterCellFormulaTexts(texts: readonly string[]): void {
  const depth = cellFormulaDepth();
  while ((cells.at(-1)?.depth ?? 0) >= depth) cells.pop();
  cells.push({ depth, texts });
}

/** The texts of the cell formula open now; none outside a cell formula. */
export function cellFormulaTexts(): readonly string[] {
  const depth = cellFormulaDepth();
  while ((cells.at(-1)?.depth ?? 0) > depth) cells.pop();
  const top = cells.at(-1);
  return top !== undefined && top.depth === depth ? top.texts : [];
}
