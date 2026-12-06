/**
 * SPARKLINE(data, [options]), from Google Sheets: a small chart drawn in the formula's cell. The
 * rules live in sparkline-math.ts. The value other formulas read is "", as the cell shows no text;
 * the chart goes to the calculation through `drawSparkline`, which the View draws from.
 */

import { referenceBounds, referenceText } from "../referenceArithmetic";
import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSoleReference } from "../spillCandidate";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { DEFAULT_SPARKLINE_OPTIONS, sparklineOptions, sparklineValues, type BlankCell } from "./sparkline-math";
import { cellGrid, isLeftOut } from "./table-args";

const NOTHING_BLANK: BlankCell = () => false;

/** Which data cells are blank: only a reference has blank cells; an array's or a call's "" is text, as in Sheets. */
function blankCellsOf(arg: string, context: FunctionContext): BlankCell {
  const bounds = isSoleReference(arg) ? referenceBounds(arg) : null;
  const isCellEmpty = context.isCellEmpty;
  if (!bounds || !isCellEmpty) return NOTHING_BLANK;
  return (row, col) => {
    const [cellRow, cellCol] = [bounds.startRow + row, bounds.startCol + col];
    return isCellEmpty(referenceText({ ...bounds, startRow: cellRow, endRow: cellRow, startCol: cellCol, endCol: cellCol }));
  };
}

const sparklineHandler: FunctionHandler = (args, context) => {
  const data = cellGrid(args, context, 0);
  const lone = data.length === 1 && data[0]?.length === 1 ? data[0][0] : undefined;
  if (isSpreadsheetErrorValue(lone)) return lone;
  const options = isLeftOut(args, 1) ? DEFAULT_SPARKLINE_OPTIONS : sparklineOptions(cellGrid(args, context, 1));
  if (isSpreadsheetErrorValue(options)) return options;
  const blank = blankCellsOf(requiredArg(context, args, 0).trim(), context);
  context.drawSparkline?.({ options, values: sparklineValues(data, options, blank) });
  return "";
};

functionRegistry.register({
  name: "SPARKLINE",
  handler: sparklineHandler,
  minArgs: 1,
  maxArgs: 2,
  description:
    'A small chart of the data drawn in the cell, whose value is empty text; options are rows of name and value, such as charttype ("line", "bar", "column" or "winloss"), color, linewidth, ymin, ymax, max, rtl, empty and nan',
  examples: ["SPARKLINE(B2:M2)", 'SPARKLINE(B2:M2, {"charttype","column";"negcolor","red"})'],
  category: "Lookup & Reference",
});
