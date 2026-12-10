/**
 * TABLE.COMPARE: not an Excel function; it lists what changed between two versions of a table matched
 * on key columns: the rows added and removed, and each value changed in a row both have, as pandas'
 * `merge(indicator=True)` and `DataFrame.compare` find them. The rules live in table-compare-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { allRead, booleanArg, cellGrid, type Read } from "./table-args";
import { comparedTable, positionHeader } from "./table-compare-math";
import { keyColumn, valuesArg } from "./table-merge-args";
import type { MergeSide } from "./table-merge-math";

const [OLD_AT, NEW_AT, KEY_AT, HAS_HEADER_AT] = [0, 1, 2, 3];

/** One version: its header row (or its columns' numbers without one), its body and its key columns. */
function versionArg(args: string[], context: FunctionContext, tableAt: number, keys: CellValue[], hasHeader: boolean): Read<MergeSide> {
  const grid = cellGrid(args, context, tableAt);
  const [header, body] = hasHeader ? [grid[0] ?? [], grid.slice(1)] : [positionHeader(grid), grid];
  const columns = allRead(keys.map((key) => keyColumn(key, header)));
  return isSpreadsheetErrorValue(columns) ? columns : { header, body, keys: columns };
}

// TABLE.COMPARE(old, new, key, [has_header])
const tableCompareHandler: FunctionHandler = (args, context) => {
  const hasHeader = booleanArg(args, context, HAS_HEADER_AT, true);
  if (isSpreadsheetErrorValue(hasHeader)) return hasHeader;
  const keys = valuesArg(args, context, KEY_AT);
  const old = versionArg(args, context, OLD_AT, keys, hasHeader);
  if (isSpreadsheetErrorValue(old)) return old;
  const next = versionArg(args, context, NEW_AT, keys, hasHeader);
  return isSpreadsheetErrorValue(next) ? next : comparedTable(old, next, hasHeader);
};

functionRegistry.register({
  name: "TABLE.COMPARE",
  handler: tableCompareHandler,
  minArgs: 3,
  maxArgs: 4,
  description:
    'Lists what changed between two versions of a table with header rows, matched on key columns (a number or a header, or an array of them): a row per row "added" or "removed", and a row per changed value ("changed", the column, the old value, the new value), as pandas\' merge indicator and DataFrame.compare; columns matched by header, one on a side only named once as "added column" or "removed column"; a key repeated on a side is #VALUE!; has_header FALSE matches columns by position; spills (not an Excel function)',
  examples: ['TABLE.COMPARE(Old!A1:C500, New!A1:C520, "id")', 'TABLE.COMPARE(A1:D50, F1:I60, {"region","sku"})', "TABLE.COMPARE(A2:C50, E2:G50, 1, FALSE)"],
  category: "Lookup & Reference",
  spills: true,
});
