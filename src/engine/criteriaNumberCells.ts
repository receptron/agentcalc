import type { CellValue } from "./types";

/** A cell a numeric ordering or inequality criteria compares: a number, never text that spells one.
 *  Excel's `">20"` skips the text "23", and its `"<>23"` counts it. */
export const isNumberCell = (value: CellValue): value is number => typeof value === "number" && !isNaN(value);

/** Whether a cell is a number that sorts against `target` as `test` asks. */
export const numberSortsAs =
  (target: number, test: (order: number) => boolean) =>
  (value: CellValue): boolean =>
    isNumberCell(value) && test(value - target);

/** Whether a cell is anything but a number equal to `target`: text, a logical, an error or a blank included. */
export const differsFromNumber =
  (target: number) =>
  (value: CellValue): boolean =>
    !(isNumberCell(value) && value === target);
