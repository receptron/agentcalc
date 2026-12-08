/**
 * GROUPBY's and PIVOTBY's function argument written as a vector of functions (`HSTACK(SUM,AVERAGE)`,
 * `VSTACK(SUM,AVERAGE)`), optionally beside a row or column of labels
 * (`VSTACK(HSTACK(SUM,AVERAGE),{"Total","Mean"})`). A row of functions lays the aggregations out across
 * the answer, a column down it. Pure: the caller resolves each leaf of the stack.
 */

import { stripOuterParens } from "../outerParens";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { splitArguments } from "../nameBinding";
import { closesBeforeEnd } from "../callExtent";

/** A stack of parts side by side (`HSTACK`, across) or one above the other (`VSTACK`, down). */
export interface Stack {
  down: boolean;
  parts: StackPart[];
}

/** A stack's part: another stack, or the text of a leaf. */
type StackPart = Stack | string;

const STACK_CALL = /^([HV])STACK\s*\(([\s\S]*)\)$/i;

/** The stack `text` is written as, every HSTACK or VSTACK in it read as one, or null when it is no stack. */
export function writtenStack(text: string): Stack | null {
  const match = STACK_CALL.exec(stripOuterParens(text.trim()));
  const inner = match?.[2];
  if (match === null || inner === undefined || closesBeforeEnd(inner)) return null;
  const parts = splitArguments(inner).map((part): StackPart => writtenStack(part) ?? part);
  return { down: match[1]?.toUpperCase() === "V", parts };
}

/** A cell of the function grid: a function, with the text it was written as, or a label. */
export type GridItem<F> = { kind: "function"; fn: F; text: string } | { kind: "label"; cell: CellValue };

export type Grid<F> = GridItem<F>[][];

/** The grid a stack makes, each leaf read by `leafOf`: parts across must be as tall as each other, parts
 *  down as wide; else #VALUE!. The first failing leaf's error comes first. */
export function stackGrid<F>(stack: Stack, leafOf: (text: string) => Grid<F> | SpreadsheetError): Grid<F> | SpreadsheetError {
  const grids = stack.parts.map((part) => (typeof part === "string" ? leafOf(part) : stackGrid(part, leafOf)));
  const failed = grids.find(isSpreadsheetErrorValue);
  if (failed !== undefined) return failed;
  const parts = grids.filter((grid): grid is Grid<F> => !isSpreadsheetErrorValue(grid));
  return stack.down ? stackedDown(parts) : stackedAcross(parts);
}

const stackedDown = <F>(parts: Grid<F>[]): Grid<F> | SpreadsheetError => {
  const width = parts[0]?.[0]?.length ?? 0;
  return parts.every((part) => part.every((row) => row.length === width)) ? parts.flat() : VALUE_ERROR;
};

const stackedAcross = <F>(parts: Grid<F>[]): Grid<F> | SpreadsheetError => {
  const height = parts[0]?.length ?? 0;
  if (!parts.every((part) => part.length === height)) return VALUE_ERROR;
  return Array.from({ length: height }, (_, row) => parts.flatMap((part) => part[row] ?? []));
};

/** The functions a grid holds, how they are laid out, and their labels when given. */
export interface FunctionVector<F> {
  functions: F[];
  texts: string[];
  down: boolean;
  labels: CellValue[] | null;
}

/** The vector a grid is: one row of functions (across) or one column (down), or two rows (columns), one
 *  of functions and one of labels; anything else is #VALUE!. */
export function functionVector<F>(grid: Grid<F>): FunctionVector<F> | SpreadsheetError {
  const columns = (grid[0] ?? []).map((_, col) => grid.map((row) => row[col]).filter((item) => item !== undefined));
  return linesVector(grid, false) ?? linesVector(columns, true) ?? VALUE_ERROR;
}

/** The vector of `lines` (the grid's rows, or its columns when `down`): one line of functions, or one
 *  of functions beside one of labels; null when they are neither. */
function linesVector<F>(lines: Grid<F>, down: boolean): FunctionVector<F> | null {
  const functionLine = lines.find((line) => line.length > 0 && line.every((item) => item.kind === "function"));
  const others = lines.filter((line) => line !== functionLine);
  if (functionLine === undefined || others.length > 1) return null;
  const labelLine = others[0];
  if (labelLine !== undefined && !labelLine.every((item) => item.kind === "label")) return null;
  const functions = functionLine.flatMap((item) => (item.kind === "function" ? [item] : []));
  const labels = labelLine?.map((item) => (item.kind === "label" ? item.cell : "")) ?? null;
  return { functions: functions.map((item) => item.fn), texts: functions.map((item) => item.text), down, labels };
}
