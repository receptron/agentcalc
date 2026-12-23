// The edge-table and node arguments the graph functions share.

import { requiredArg, type FunctionContext } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR } from "../spreadsheet-errors";
import { edgeListOf, nodeNumber, type EdgeList } from "./edge-list";
import { cellGrid, valueOrError, type Read } from "./table-args";

export const edgesArg = (args: string[], context: FunctionContext): Read<EdgeList> => edgeListOf(cellGrid(args, context, 0));

/** The node named by the argument at `index`: its error, or #N/A when it is not in the graph. */
export function nodeArg(args: string[], context: FunctionContext, index: number, list: EdgeList): Read<number> {
  const cell = valueOrError(requiredArg(context, args, index), context);
  if (isSpreadsheetErrorValue(cell)) return cell;
  return nodeNumber(list, cell) ?? NA_ERROR;
}
