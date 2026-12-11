/**
 * TABLE.COMPARE: not an Excel function; it lists what changed between two versions of a table matched
 * on key columns: the rows added and removed, and each value changed in a row both have, as pandas'
 * `merge(indicator=True)` and `DataFrame.compare` find them. The rules live in table-compare-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { allRead, booleanArg, cellGrid, isLeftOut, numberArg, optionalNumberArg, type Read } from "./table-args";
import type { Tolerance } from "./table-compare-tolerance";
import { comparedTable, positionHeader } from "./table-compare-math";
import { keyColumn, valuesArg } from "./table-merge-args";
import type { MergeSide } from "./table-merge-math";

const [OLD_AT, NEW_AT, KEY_AT, HAS_HEADER_AT, ABSOLUTE_AT, RELATIVE_AT] = [0, 1, 2, 3, 4, 5];

/** The tolerance numpy's isclose would take (atol, then rtol, 0 when left out); null for none, so values compare
 *  exactly; #NUM! for a negative one. */
function toleranceArg(args: string[], context: FunctionContext): Read<Tolerance | null> {
  if (isLeftOut(args, ABSOLUTE_AT)) return isLeftOut(args, RELATIVE_AT) ? null : toleranceOf(0, numberArg(args, context, RELATIVE_AT));
  return toleranceOf(numberArg(args, context, ABSOLUTE_AT), optionalNumberArg(args, context, RELATIVE_AT, 0));
}

function toleranceOf(absolute: Read<number>, relative: Read<number>): Read<Tolerance> {
  if (isSpreadsheetErrorValue(absolute)) return absolute;
  if (isSpreadsheetErrorValue(relative)) return relative;
  return absolute < 0 || relative < 0 ? NUM_ERROR : { absolute, relative };
}

/** One version: its header row (or its columns' numbers without one), its body and its key columns. */
function versionArg(args: string[], context: FunctionContext, tableAt: number, keys: CellValue[], hasHeader: boolean): Read<MergeSide> {
  const grid = cellGrid(args, context, tableAt);
  const [header, body] = hasHeader ? [grid[0] ?? [], grid.slice(1)] : [positionHeader(grid), grid];
  const columns = allRead(keys.map((key) => keyColumn(key, header)));
  return isSpreadsheetErrorValue(columns) ? columns : { header, body, keys: columns };
}

// TABLE.COMPARE(old, new, key, [has_header], [atol], [rtol])
const tableCompareHandler: FunctionHandler = (args, context) => {
  const hasHeader = booleanArg(args, context, HAS_HEADER_AT, true);
  if (isSpreadsheetErrorValue(hasHeader)) return hasHeader;
  const tolerance = toleranceArg(args, context);
  if (isSpreadsheetErrorValue(tolerance)) return tolerance;
  const keys = valuesArg(args, context, KEY_AT);
  const old = versionArg(args, context, OLD_AT, keys, hasHeader);
  if (isSpreadsheetErrorValue(old)) return old;
  const next = versionArg(args, context, NEW_AT, keys, hasHeader);
  return isSpreadsheetErrorValue(next) ? next : comparedTable(old, next, hasHeader, tolerance);
};

functionRegistry.register({
  name: "TABLE.COMPARE",
  handler: tableCompareHandler,
  minArgs: 3,
  maxArgs: 6,
  description:
    'Lists what changed between two versions of a table with header rows, matched on key columns (a number or a header, or an array of them): a row per row "added" or "removed", and a row per changed value ("changed", the column, the old value, the new value), as pandas\' merge indicator and DataFrame.compare; columns matched by header, one on a side only named once as "added column" or "removed column"; a key repeated on a side is #VALUE!; has_header FALSE matches columns by position; atol and rtol let two numbers count as unchanged when |old - new| <= atol + rtol*|new|, as numpy.isclose (exact when left out; a negative one is #NUM!); spills (not an Excel function)',
  examples: [
    'TABLE.COMPARE(Old!A1:C500, New!A1:C520, "id")',
    'TABLE.COMPARE(A1:D50, F1:I60, {"region","sku"})',
    "TABLE.COMPARE(A2:C50, E2:G50, 1, FALSE)",
    'TABLE.COMPARE(Bank!A1:D500, Ledger!A1:D520, "ref", TRUE, 0.01)',
  ],
  category: "Lookup & Reference",
  spills: true,
});
