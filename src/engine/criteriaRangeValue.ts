// Which texts at a criteria function's range place are a calculated value, read as the one cell (or table) its value
// is, as a name LET binds to it. Stated as what is permitted: anything else is read as a reference, as before.

import { isBareName, writtenNames, type WrittenName } from "./calledText";
import { blankedLiterals } from "./percentOperator";
import { isUnion } from "./referenceAreas";
import { answersTable, functionRegistry } from "./registry";
import { evaluatesAlike } from "./answersAlike";
import { isValueCategoryCall } from "./valueCategories";

// A range, spill, sheet or error sign: the text may name a reference, or is read as an error first.
const REFERENCE_SIGN = /[:#!]/;

/** Whether a written name is a logical word or a call of a built-in that calculates from the values it is handed. */
const namesValue = (written: WrittenName): boolean =>
  !written.isReference && !isBareName(written) && (written.callOpen === -1 || isValueCategoryCall(written.name));

/** Whether `text` is a calculation that reads no cell, answers no table and draws nothing: literals, operators,
 *  logical words and calls of value-category built-ins (`isValueCategoryCall`) answering alike, with no range, spill,
 *  sheet or error sign and no union. A drawing value keeps main's reading: read once, it would change the draws. */
export function isCalculatedValue(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed === "" || REFERENCE_SIGN.test(blankedLiterals(trimmed)) || isUnion(trimmed) || answersTable(trimmed)) return false;
  return writtenNames(trimmed).every(namesValue) && evaluatesAlike(trimmed, (name) => functionRegistry.isBuiltIn(name));
}
