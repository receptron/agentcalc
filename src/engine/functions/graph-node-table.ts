/**
 * The tables the graph-structure functions spill, refused as #NUM! when they hold more cells than the sheet
 * allows. Pure.
 */

import { fitsInSheet } from "../cellArray";
import { NUM_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";

const NODE_TABLE_COLUMNS = 2;

/** Whether a table of each node beside one value fits the sheet: known before any value is computed. */
export const nodeTableFits = (nodeCount: number): boolean => fitsInSheet(nodeCount, NODE_TABLE_COLUMNS);

/** Each node beside its value, or #NUM! past the sheet's cells. */
export const nodeTable = (nodes: readonly CellValue[], values: readonly number[]): CellValue[][] | typeof NUM_ERROR =>
  nodeTableFits(nodes.length) ? nodes.map((node, at) => [node, values[at] ?? 0]) : NUM_ERROR;

/** Rows of `width` cells, or #NUM! past the sheet's cells. */
export const fittedRows = (rowCount: number, width: number, row: (at: number) => CellValue[]): CellValue[][] | typeof NUM_ERROR =>
  fitsInSheet(rowCount, width) ? Array.from({ length: rowCount }, (_unused, at) => row(at)) : NUM_ERROR;
