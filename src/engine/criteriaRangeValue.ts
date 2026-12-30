// Which texts at a criteria function's range place are a calculated value, read as the one cell (or table) its value
// is, as a name LET binds to it. Stated as what is permitted: anything else is read as a reference, as before.

import { isBareName, writtenNames, type WrittenName } from "./calledText";
import { blankedLiterals } from "./percentOperator";
import { isUnion } from "./referenceAreas";
import { answersTable, functionRegistry } from "./registry";
import { evaluatesAlike } from "./answersAlike";
import { writesOnlyPermittedTokens } from "./permittedTokens";
import { isValueCategoryCall } from "./valueCategories";

/** Whether a written name is a logical word or a call `isValueCategoryCall` permits. */
const namesValue = (written: WrittenName): boolean =>
  !written.isReference && !isBareName(written) && (written.callOpen === -1 || isValueCategoryCall(written.name));

/** Whether `text` is a calculation that reads no cell, answers no table and draws nothing: written only in tokens the
 *  permitted-token scan accounts for (literals, operators, logical words, calls `isValueCategoryCall` permits), each
 *  name the name scan reads permitted too, answering alike, and no union. A draw there reaches the call as the value
 *  the evaluator read ahead. */
export function isCalculatedValue(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed === "" || isUnion(trimmed) || answersTable(trimmed)) return false;
  if (!writesOnlyPermittedTokens(blankedLiterals(trimmed), { call: isValueCategoryCall, localNames: false })) return false;
  return writtenNames(trimmed).every(namesValue) && evaluatesAlike(trimmed, (name) => functionRegistry.isBuiltIn(name));
}
