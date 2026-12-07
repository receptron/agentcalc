/**
 * A blank cell standing alone as one side of a comparison: Excel compares it as whatever the
 * other side is — 0 beside a number, FALSE beside a logical value, "" beside text — where the
 * substitution has already read it as 0. A blank array element (blankElement.ts) compares as a blank
 * cell does: while a comparison is read, it stays written as its call so its side is known.
 */

import { BLANK_ELEMENT_CALL } from "./blankElement";
import { stripOuterParens } from "./outerParens";
import { blankedLiterals } from "./percentOperator";
import type { CellValue } from "./types";

/** What a blank compares as beside `other`. */
export const blankBeside = (other: CellValue): CellValue => {
  if (typeof other === "number") return 0;
  return typeof other === "boolean" ? false : "";
};

/**
 * The comparison's values with each blank side read as `blankBeside` its left neighbour (the
 * right one for the first side). In a chain the left neighbour of a later side is the result so
 * far, a logical value; a neighbour that is blank too compares as it was read.
 */
export function withBlankSides(values: readonly CellValue[], isBlankSide: readonly boolean[]): CellValue[] {
  return values.map((value, index) => {
    if (!isBlankSide[index]) return value;
    if (index === 0) return blankBeside(values[1] ?? 0);
    return index === 1 ? blankBeside(values[0] ?? 0) : false;
  });
}

/** Whether a comparison side is nothing but a blank element written as its call, perhaps in brackets. */
export const isBlankElementOperand = (operand: string): boolean => stripOuterParens(operand).trim() === BLANK_ELEMENT_CALL;

const BLANK_AS_NUMBER = "(0)";

/** Where each blank element written as its call starts in `expr`, a string literal spelling it left out. */
function blankElementCallStarts(expr: string): number[] {
  const masked = blankedLiterals(expr);
  const starts: number[] = [];
  for (let at = masked.indexOf(BLANK_ELEMENT_CALL); at >= 0; at = masked.indexOf(BLANK_ELEMENT_CALL, at + BLANK_ELEMENT_CALL.length)) starts.push(at);
  return starts;
}

/** `expr` with each blank element written as its call read as 0, as arithmetic reads a blank cell. */
export const blankElementCallsAsZero = (expr: string): string =>
  blankElementCallStarts(expr).reduceRight((text, at) => text.slice(0, at) + BLANK_AS_NUMBER + text.slice(at + BLANK_ELEMENT_CALL.length), expr);
