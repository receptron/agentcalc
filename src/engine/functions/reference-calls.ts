/**
 * OFFSET and INDIRECT. Their calls are replaced by the reference they name before a formula is
 * evaluated (referenceCalls.ts), so these handlers answer only when a call reaches one directly:
 * with the cells of that reference. Registered so the names are known and a formula holding one is
 * read as one that may spill.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetError, spreadsheetError } from "../spreadsheet-errors";
import { resolvedCall } from "../referenceCalls";
import type { FormulaValue } from "../types";

/** The cells a resolved reference names, or the error it resolved to. */
function cellsOf(reference: string, context: FunctionContext): FormulaValue {
  if (isSpreadsheetError(reference)) return spreadsheetError(reference);
  return reference.includes(":") && context.getRangeGrid ? context.getRangeGrid(reference) : context.getCellValue(reference);
}

const referenceHandler =
  (name: string): FunctionHandler =>
  (args, context) =>
    cellsOf(resolvedCall(name, args.join(","), context), context);

functionRegistry.register({
  name: "OFFSET",
  handler: referenceHandler("OFFSET"),
  spills: true,
  minArgs: 3,
  maxArgs: 5,
  description: "Returns the reference a number of rows and columns from a reference, of a given height and width",
  examples: ["SUM(OFFSET(A1, 1, 0, 3, 1))", "OFFSET(A1, 2, 1)"],
  category: "Lookup & Reference",
});

functionRegistry.register({
  name: "INDIRECT",
  handler: referenceHandler("INDIRECT"),
  spills: true,
  minArgs: 1,
  maxArgs: 2,
  description: "Returns the reference written in a text, in A1 or R1C1 style",
  examples: ['INDIRECT("B2")', 'SUM(INDIRECT("A1:A" & B1))'],
  category: "Lookup & Reference",
});
