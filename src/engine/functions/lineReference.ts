/**
 * A series argument that is a reference reaching past the sheet, checked for being one row or one column from its
 * stored cells (sparseCells.ts) before its places are laid out: a block of billions of blank places would not fit.
 */

import type { FunctionContext } from "../registry";
import { VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { isGridReference } from "./table-args";

/** Whether `size` places in rows of `columns` make one row or one column. */
export const isLineShape = (size: number, columns: number): boolean => columns === 1 || size === columns;

/** #VALUE! for a reference reaching past the sheet that is neither one row nor one column; null for any other argument. */
export function notALineReference(arg: string, context: FunctionContext): SpreadsheetError | null {
  const trimmed = arg.trim();
  const stored = isGridReference(trimmed) ? context.getSparseRangeValues?.(trimmed) : null;
  return stored && !isLineShape(stored.size, stored.columns) ? VALUE_ERROR : null;
}
