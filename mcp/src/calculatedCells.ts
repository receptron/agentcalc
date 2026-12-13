import type { CalculatedSheet, CellValue } from "agentcalc";
import { addressOf, type GridPosition } from "./cellAddress.ts";
import { toJsonCellValue, type JsonCellValue } from "./cellValue.ts";

export interface CellMessage {
  cell: string;
  message: string;
}

export interface Area {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

export const valueAt = (sheet: CalculatedSheet, { row, col }: GridPosition): JsonCellValue => {
  const value: CellValue | undefined = sheet.data[row]?.[col];
  return toJsonCellValue(value);
};

const rangeOf = (first: number, last: number): number[] => Array.from({ length: last - first + 1 }, (_, offset) => first + offset);

/** Every position of `area`, row by row. */
export const positionsOf = (area: Area): GridPosition[] =>
  rangeOf(area.top, area.bottom).flatMap((row) => rangeOf(area.left, area.right).map((col) => ({ row, col })));

export const spilledPositions = (sheet: CalculatedSheet): GridPosition[] => (sheet.spills ?? []).flatMap(({ area }) => positionsOf(area));

export const messagesOf = (sheet: CalculatedSheet): CellMessage[] => sheet.errors.map(({ cell, error }) => ({ cell: addressOf(cell), message: error }));

export const isAt = (position: GridPosition) => (other: GridPosition) => other.row === position.row && other.col === position.col;
