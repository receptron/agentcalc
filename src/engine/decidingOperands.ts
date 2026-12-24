/**
 * The array operands a choosing call's decision calculated (`RANDARRAY(1,A2)` in `IF(RANDARRAY(1,A2)<0.2,1,2)`), noted
 * while it decides. A decision a table settles leaves the call to be taken element by element, which calculates those
 * operands again: they are then kept in the reader's scope (readAheadValues.ts) and taken there, so an operand
 * that draws is drawn once. A decision one value settles keeps nothing, as the call is not taken over its operands.
 */
import type { CellCoordinates } from "./cellCoordinates";
import type { FormulaValue } from "./types";
import { isCellArray } from "./cellArray";
import { keepReadAhead, readAheadKey, takeReadAhead } from "./readAheadValues";

/** An operand's text and its value as calculated. */
export interface NotedOperand {
  text: string;
  value: FormulaValue;
}

const noting: NotedOperand[][] = [];

/** `read`, with every operand calculated while it runs noted in `noted` (the innermost decision's, when they nest). */
export function notingOperands<T>(noted: NotedOperand[], read: () => T): T {
  noting.push(noted);
  try {
    return read();
  } finally {
    noting.pop();
  }
}

/** Notes an operand calculated, for the decision under way, if any. */
export const noteOperand = (operand: NotedOperand): void => {
  noting.at(-1)?.push(operand);
};

const keyOf = (text: string): string => readAheadKey("OPERAND", [text], 0);

/** Whether `value` is a table of more than one cell, which reads alike whether a one-cell table's shape is kept or not
 *  and which the call is always taken element by element over. */
const isManyCellTable = (value: FormulaValue): boolean => isCellArray(value) && (value.length > 1 || (value[0]?.length ?? 0) > 1);

/** Keeps the operands a decision noted that answered tables of more than one cell, for the call's own calculation over
 *  them to take, where the reader's argument is the choice `choice` itself (readAheadValues.ts). A one-cell answer is left out: the call over it is read again by its own function, which reads it anew. */
export const keepDecidingOperands = (cell: CellCoordinates | undefined, noted: readonly NotedOperand[], choice: string): void =>
  noted.filter(({ value }) => isManyCellTable(value)).forEach(({ text, value }) => keepReadAhead(cell, keyOf(text), value, choice));

/** An operand's value kept by a decision, taken now; undefined when none is kept for it. */
export const takeDecidingOperand = (cell: CellCoordinates | undefined, text: string): { value: FormulaValue } | undefined => takeReadAhead(cell, keyOf(text));
