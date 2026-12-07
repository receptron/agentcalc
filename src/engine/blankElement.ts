/**
 * A blank element of an array: what Excel keeps where a blank cell is read into an array (`SORT(A1:A3)`
 * with A2 empty) or EXPAND pads with an empty pad_with. COUNT skips it, ISBLANK of it is TRUE, AND skips
 * it, and a spill shows it as 0. It reads as a blank cell reads: "" where text is read, 0 where a number
 * is (`blankElementRead`). Only the readers that ask for it (`evaluateKeepingBlanks`) ever see one:
 * every other read of a formula's value has it as 0, as before it existed. Pure.
 */

import type { CellArray, CellValue, FormulaValue } from "./types";

/** The one blank element: an object of its own class, so no number, text, logical value or error is it. */
export class BlankElement {
  /** Tells the type apart from any other object a value could be mistaken for. */
  readonly kind = "blank element";

  toString(): string {
    return "";
  }
}

export const BLANK_ELEMENT = new BlankElement();

export const isBlankElement = (value: unknown): value is BlankElement => value instanceof BlankElement;

/** How an element is written into a formula taken element by element: an engine call answering the
 *  blank element, so each reader reads it as it reads a blank element. */
export const BLANK_ELEMENT_CALL = "ARRAY.BLANK()";

/** Whether a reader takes a value as text (`&` joining it alone, LEN, CONCAT) or as a number. */
export type BlankReading = "text" | "number";

const BLANK_READ: Readonly<Record<BlankReading, string | number>> = { text: "", number: 0 };

/** `value` as `reading` reads it, as a blank cell is read: a blank element is "" as text and 0 as a number. */
export const blankElementRead = (value: CellValue, reading: BlankReading): Exclude<CellValue, BlankElement> =>
  isBlankElement(value) ? BLANK_READ[reading] : value;

const cellWithBlankAsZero = (value: CellValue): CellValue => blankElementRead(value, "number");

const holdsBlankElement = (table: CellArray): boolean => table.some((row) => row.some(isBlankElement));

/** `value` with each blank element as 0, as every reader that does not ask for blank elements reads it;
 *  a value without one is returned as it is. */
export function blankElementsAsZero(value: FormulaValue): FormulaValue {
  if (!Array.isArray(value)) return cellWithBlankAsZero(value);
  return holdsBlankElement(value) ? value.map((row) => row.map(cellWithBlankAsZero)) : value;
}

/** `table` with a blank element at each place `blankRows` marks, row by row. */
export const blankElementsPlaced = (table: CellArray, blankRows: readonly (readonly boolean[])[]): CellArray =>
  blankRows.some((row) => row.includes(true))
    ? table.map((row, rowIndex) => row.map((cell, col) => (blankRows[rowIndex]?.[col] === true ? BLANK_ELEMENT : cell)))
    : table;

/** Which cells of `table` are blank elements, row by row. */
export const blankElementRows = (table: CellArray): boolean[][] => table.map((row) => row.map(isBlankElement));
