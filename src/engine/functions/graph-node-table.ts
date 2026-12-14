/**
 * The table GRAPH.COMMUNITIES and GRAPH.CLUSTERING spill: each node beside one value, refused as #NUM! when
 * it holds more cells than the sheet allows. Pure.
 */

import { fitsInSheet } from "../cellArray";
import { NUM_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";

const NODE_TABLE_COLUMNS = 2;

/** Each node beside its value, or #NUM! past the sheet's cells. */
export const nodeTable = (nodes: readonly CellValue[], values: readonly number[]): CellValue[][] | typeof NUM_ERROR =>
  fitsInSheet(nodes.length, NODE_TABLE_COLUMNS) ? nodes.map((node, at) => [node, values[at] ?? 0]) : NUM_ERROR;
