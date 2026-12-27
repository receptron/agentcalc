/**
 * SINGLE, the function `@` stands for: the one value an argument gives where one is needed. Each `@`
 * of a reference, and each SINGLE of one written out, is replaced by the cell it picks before the
 * formula is evaluated (implicitIntersection.ts), so this handler meets a reference only when a call
 * names it (`@INDEX(A1:B5,0,1)`, `@IF(TRUE,A1:A5)`), and otherwise a value: a table's first value.
 */

import { functionRegistry, requiredArg, type FunctionHandler } from "../registry";
import { isCellArray } from "../cellArray";
import { isSoleReference } from "../spillCandidate";
import { isSpreadsheetError, spreadsheetError, VALUE_ERROR } from "../spreadsheet-errors";
import { withIntersectionsResolved } from "../implicitIntersection";
import { readerArgument, referenceNamedBy } from "./chosenArgument";
import { enterReadAheadArgument, leaveReadAheadArgument } from "../readAheadValues";

/** A table's first value, or the value itself. */
const firstValue = (value: ReturnType<FunctionHandler>): ReturnType<FunctionHandler> => (isCellArray(value) ? (value[0]?.[0] ?? VALUE_ERROR) : value);

/** `@` of the reference `named`, as the cell it picks. */
const intersected = (named: string, context: Parameters<FunctionHandler>[1]): string => withIntersectionsResolved(`@${named}`, context.currentCell);

const singleHandler: FunctionHandler = (args, context) => {
  const arg = readerArgument(requiredArg(context, args, 0), context);
  enterReadAheadArgument(context.currentCell, arg);
  try {
    const named = referenceNamedBy(arg, context);
    if (named !== null && isSpreadsheetError(named)) return spreadsheetError(named);
    if (named !== null && isSoleReference(named)) return context.evaluateFormula(intersected(named, context));
    return firstValue((context.evaluateValue ?? context.evaluateFormula)(arg));
  } finally {
    leaveReadAheadArgument();
  }
};

functionRegistry.register({
  name: "SINGLE",
  handler: singleHandler,
  minArgs: 1,
  maxArgs: 1,
  description:
    "Returns one value by implicit intersection: the cell of a range on the formula's row or column, or an array's first value; written @ before the value",
  examples: ["@A1:A10", "SINGLE(A:A)"],
  category: "Lookup & Reference",
});
