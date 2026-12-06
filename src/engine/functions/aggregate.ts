/**
 * AGGREGATE: one of nineteen functions, leaving out nested SUBTOTAL / AGGREGATE cells or error
 * values as its options say. The function itself is the registered one: functions 1–13 are handed
 * the references cut around the cells left out, 14–19 the numbers left as an array, with k.
 */

import { cellsOf, isCellArray } from "../cellArray";
import { renderOperand } from "../expressionText";
import { aggregateFunctionName, aggregateOptions, isNestedTotalFormula, takesArrayAndK, type AggregateOptions } from "../aggregateOptions";
import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSoleReference } from "../spillCandidate";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { answerOverNothing, namesCell, rangesWithout, writtenReferences } from "../subtotalRanges";
import type { CellValue, FormulaValue } from "../types";
import { numberArg } from "./distribution-args";

// Excel takes up to 253 references after function_num and options.
const MAX_AGGREGATE_REFS = 253;
const LEADING_ARGS = 2;

/** Whether the cell `ref` names is one these options leave out; never the cell being calculated. */
const skipper =
  (options: AggregateOptions, context: FunctionContext) =>
  (ref: string): boolean => {
    const here = context.currentCell;
    if (here !== undefined && namesCell(ref, context.currentSheet, here.row, here.col)) return false;
    if (options.skipNested && isNestedTotalFormula(context.cellFormula?.(ref) ?? null)) return true;
    return options.skipErrors && isSpreadsheetErrorValue(context.getCellValue(ref));
  };

/** The values of the array argument, the cells these options leave out gone. */
function arrayValues(arg: string, context: FunctionContext, isSkipped: (ref: string) => boolean, options: AggregateOptions): CellValue[] {
  const text = arg.trim();
  if (isSoleReference(text)) return rangesWithout(text, isSkipped).flatMap((piece) => context.getRangeValuesRaw?.(piece) ?? context.getRangeValues(piece));
  const value = context.evaluateValue ? context.evaluateValue(text) : context.evaluateFormula(text);
  return cellsOf(value).filter((cell) => !(options.skipErrors && isSpreadsheetErrorValue(cell)));
}

const K_INDEX = LEADING_ARGS + 1;

/** LARGE … QUARTILE.EXC over the numbers left, with k: k is required (#VALUE! without it), and its
 *  error, then the first error kept in the array, is the answer. */
function overArray(name: string, args: string[], context: FunctionContext, options: AggregateOptions): FormulaValue {
  // The array form takes exactly an array and k.
  if (args.length !== K_INDEX + 1) return VALUE_ERROR;
  const k = numberArg(args, context, K_INDEX);
  if (isSpreadsheetErrorValue(k)) return k;
  const values = arrayValues(requiredArg(context, args, LEADING_ARGS), context, skipper(options, context), options);
  const error = values.find((value): value is SpreadsheetError => isSpreadsheetErrorValue(value));
  if (error) return error;
  const numbers = values.filter((value): value is number => typeof value === "number");
  if (numbers.length === 0) return NUM_ERROR;
  const func = functionRegistry.get(name);
  return func ? func.handler([`{${numbers.join(",")}}`, String(k)], { ...context, functionName: name }) : VALUE_ERROR;
}

/** An element of an array constant standing for `value`. */
const constantElement = (value: CellValue): string => (typeof value === "boolean" ? String(value).toUpperCase() : renderOperand(value));

/** A calculated argument (`A1:A3*2`) with its errors gone, as an array constant; as written when
 *  the options keep errors or it answers no table. */
function withoutErrors(arg: string, context: FunctionContext, options: AggregateOptions): string[] {
  if (!options.skipErrors || !context.evaluateValue) return [arg];
  const value = context.evaluateValue(arg);
  if (!isCellArray(value)) return isSpreadsheetErrorValue(value) ? [] : [arg];
  const kept = cellsOf(value).filter((cell) => !isSpreadsheetErrorValue(cell));
  return kept.length === 0 ? [] : [`{${kept.map(constantElement).join(",")}}`];
}

/** Functions 1–13 over the references cut around the cells left out, and calculated arguments
 *  with their errors gone. */
function overReferences(name: string, args: string[], context: FunctionContext, options: AggregateOptions): FormulaValue {
  const isSkipped = skipper(options, context);
  const refs = writtenReferences(args.slice(LEADING_ARGS)).flatMap((arg) =>
    isSoleReference(arg.trim()) ? rangesWithout(arg.trim(), isSkipped) : withoutErrors(arg, context, options),
  );
  const func = functionRegistry.get(name);
  if (!func) return VALUE_ERROR;
  return refs.length === 0 ? answerOverNothing(name) : func.handler(refs, { ...context, functionName: name });
}

const aggregateHandler: FunctionHandler = (args, context) => {
  const functionNumber = numberArg(args, context, 0);
  if (isSpreadsheetErrorValue(functionNumber)) return functionNumber;
  const optionsNumber = numberArg(args, context, 1);
  if (isSpreadsheetErrorValue(optionsNumber)) return optionsNumber;
  const name = aggregateFunctionName(functionNumber);
  const options = aggregateOptions(optionsNumber);
  if (name === null || options === null) return VALUE_ERROR;
  return takesArrayAndK(functionNumber) ? overArray(name, args, context, options) : overReferences(name, args, context, options);
};

functionRegistry.register({
  name: "AGGREGATE",
  handler: aggregateHandler,
  minArgs: 3,
  maxArgs: MAX_AGGREGATE_REFS + LEADING_ARGS,
  description: "Returns one of 19 aggregates (9 SUM, 1 AVERAGE, 14 LARGE, …), leaving out errors (options 6) or nested subtotals (options 0)",
  examples: ["AGGREGATE(9, 6, B2:B10)", "AGGREGATE(14, 6, B2:B10, 2)"],
  category: "Mathematical",
});
