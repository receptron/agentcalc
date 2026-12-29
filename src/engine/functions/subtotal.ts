/**
 * SUBTOTAL: one of eleven functions over references, leaving out the cells that hold another
 * SUBTOTAL or AGGREGATE and the rows a filter hides, and with 101–111 the rows hidden by hand too. The function itself is the registered one (SUM, AVERAGE, …), handed the references
 * cut around those cells (subtotalRanges.ts).
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { isSoleReference } from "../spillCandidate";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../spreadsheet-errors";
import { holdsNestedTotal } from "../aggregateOptions";
import { answerOverNothing, namesCell, rangesWithout, subtotalFunctionName, subtotalSkipsHiddenRows, writtenReferences } from "../subtotalRanges";
import { pastSheetOf } from "./keptSubtotalRanges";
import { leavesRowOut, type FilteringTotal } from "../filteredRows";
import { numberArg } from "./distribution-args";

// Excel takes up to 254 references.
const MAX_SUBTOTAL_REFS = 254;

const subtotalHandler: FunctionHandler = (args, context) => {
  const functionNumber = numberArg(args, context, 0);
  if (isSpreadsheetErrorValue(functionNumber)) return functionNumber;
  const name = subtotalFunctionName(functionNumber);
  const func = name === null ? undefined : functionRegistry.get(name);
  if (name === null || func === undefined) return VALUE_ERROR;
  const here = context.currentCell;
  const isOwnCell = (ref: string): boolean => here !== undefined && namesCell(ref, context.currentSheet, here.row, here.col);
  const total: FilteringTotal = { kind: "SUBTOTAL", skipsHiddenRows: subtotalSkipsHiddenRows(functionNumber) };
  const isLeftOut = (ref: string): boolean =>
    holdsNestedTotal(context.answeringFormula?.(ref) ?? null) || leavesRowOut(total, context.rowHiding?.(ref) ?? "shown");
  const isSkipped = (ref: string): boolean => !isOwnCell(ref) && isLeftOut(ref);
  const refs = writtenReferences(args.slice(1)).flatMap((arg) =>
    isSoleReference(arg.trim()) ? rangesWithout(arg.trim(), isSkipped, pastSheetOf(arg.trim(), context)) : [arg],
  );
  return refs.length === 0 ? answerOverNothing(name) : func.handler(refs, { ...context, functionName: name });
};

functionRegistry.register({
  name: "SUBTOTAL",
  handler: subtotalHandler,
  minArgs: 2,
  maxArgs: MAX_SUBTOTAL_REFS + 1,
  description:
    "Returns a subtotal (1 AVERAGE, 2 COUNT, 3 COUNTA, 4 MAX, 5 MIN, 6 PRODUCT, 7 STDEV, 8 STDEVP, 9 SUM, 10 VAR, 11 VARP; 101–111 the same leaving hidden rows out), skipping other SUBTOTALs and AGGREGATEs in its ranges and the rows a filter hides",
  examples: ["SUBTOTAL(9, B2:B10)", "SUBTOTAL(1, B2:B10)"],
  category: "Mathematical",
});
