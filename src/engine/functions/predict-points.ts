/**
 * The points a classifier answers at, as TREE, LDA, MLP and SVM read them.
 */

import type { FunctionContext } from "../registry";
import { pointsOf, type ClassData } from "./class-data-math";
import { cellBlock, isLeftOut, type Read } from "./table-args";

/** The argument at `index` read as points as wide as the training rows, or the training rows when it is left out. */
export function predictPointsArg(args: string[], context: FunctionContext, data: ClassData, index: number): Read<number[][]> {
  if (isLeftOut(args, index)) return data.rows;
  return pointsOf(cellBlock(args, context, index), data.rows[0]?.length ?? 0, data.byRows);
}
