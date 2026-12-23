/**
 * The two lists a paired function reads (the model metrics, CLUSTER.AGREEMENT, the group trend test), each a
 * reference reaching past the sheet kept as its stored cells, so a huge blank reference is paired without laying
 * out its places.
 */

import type { FunctionContext } from "../registry";
import type { SpreadsheetError } from "../spreadsheet-errors";
import { denseCells, type SparseCells } from "../sparseCells";
import { cellBlock } from "./table-args";
import { storedMetricPairs, type MetricPairs } from "./metric-pairs-math";

function storedCellsArg(args: string[], context: FunctionContext, index: number): SparseCells {
  const block = cellBlock(args, context, index);
  return Array.isArray(block) ? denseCells(block.flat()) : block;
}

/** The pairs of arguments 0 and 1 (metricPairs). */
export function metricPairsArg(args: string[], context: FunctionContext): MetricPairs | SpreadsheetError {
  const actual = storedCellsArg(args, context, 0);
  return storedMetricPairs(actual, storedCellsArg(args, context, 1));
}
