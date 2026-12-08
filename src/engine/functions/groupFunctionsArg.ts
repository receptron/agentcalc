/**
 * Reading GROUPBY's and PIVOTBY's function argument: one function (a name, a LAMBDA, PERCENTOF), or a
 * vector of them written with HSTACK / VSTACK, beside labels or not (groupFunctions.ts).
 */

import { bareName, writtenLambda } from "../nameBinding";
import { functionRegistry, type FunctionContext } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import type { Aggregate } from "./group-by-math";
import { groupAggregatorFor } from "./groupAggregator";
import { functionLabel } from "./groupByLabels";
import { singleFunction, type GroupFunctions } from "./groupFunctionLayout";
import { functionVector, stackGrid, writtenStack, type Grid, type GridItem } from "./groupFunctions";
import { placedTableArg, tableArg } from "./table-args";

/** A function argument as an aggregate, or the error Excel answers for it: a bare name of no function
 *  answers what it holds when that is an error (`NOPE`, naming nothing, is #NAME?), else #VALUE!. */
function aggregateOf(arg: string, context: FunctionContext): Aggregate | SpreadsheetError {
  const aggregate = groupAggregatorFor(arg, context);
  const name = bareName(arg);
  if (!isSpreadsheetErrorValue(aggregate) || name === null || functionRegistry.hasFunction(name)) return aggregate;
  const held = tableArg([arg], context, 0)[0]?.[0];
  return isSpreadsheetErrorValue(held) ? held : aggregate;
}

/** A leaf of a stack: a function, or the label cells it holds; one that is no function and holds an error
 *  (or names a function it cannot call, or is a LAMBDA) answers as the function argument would. */
function leafGrid(text: string, context: FunctionContext): Grid<Aggregate> | SpreadsheetError {
  if (text.trim() === "") return VALUE_ERROR;
  const aggregate = aggregateOf(text, context);
  if (!isSpreadsheetErrorValue(aggregate)) return [[{ kind: "function", fn: aggregate, text }]];
  const name = bareName(text);
  if ((name !== null && functionRegistry.hasFunction(name)) || writtenLambda(text) !== null) return aggregate;
  const cells = placedTableArg([text], context, 0);
  const error = cells.flat().find(isSpreadsheetErrorValue);
  if (error !== undefined) return aggregate;
  return cells.map((row) => row.map(labelItem));
}

const labelItem = (cell: CellValue): GridItem<Aggregate> => ({ kind: "label", cell });

/** The functions a function argument names: one, or a written vector of them laid out across or down. */
export function groupFunctionsOf(arg: string, context: FunctionContext): GroupFunctions | SpreadsheetError {
  const stack = writtenStack(arg);
  if (stack === null) {
    const aggregate = aggregateOf(arg, context);
    return isSpreadsheetErrorValue(aggregate) ? aggregate : singleFunction(aggregate);
  }
  const grid = stackGrid(stack, (text) => leafGrid(text, context));
  const vector = isSpreadsheetErrorValue(grid) ? grid : functionVector(grid);
  if (isSpreadsheetErrorValue(vector)) return vector;
  const labels = vector.labels ?? (vector.functions.length > 1 ? vector.texts.map(functionLabel) : null);
  return { aggregates: vector.functions, down: vector.down, labels };
}
