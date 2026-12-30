// The readers that read a chosen range chain (passingRangeChain.ts) as the range it bounds, and the arguments they may.

import { blankedLiterals } from "./percentOperator";
import { NAME_CHARACTERS } from "./nameCharacters";
import { answersAnew } from "./answersAlike";
import { SAMPLERS } from "./streamSeedSlot";
import { bindingScopes, isBoundAt, type BindingScope } from "./bindingScopes";

// Each reads its arguments' cells in order and nothing else of them: no filtering, counting from the text, or reading
// another argument first.
const READERS = new Set(["SUM", "AVERAGE", "MIN", "MAX", "COUNT", "AND", "OR", "XOR"]);

const NAME_RUN = new RegExp(`[${NAME_CHARACTERS}]+`, "gu");

/** Whether the function the evaluator calls as `name` reads a chosen range chain as the range it bounds. */
export const readsChosenRangeChains = (name: string): boolean => READERS.has(name.toUpperCase());

/** Whether `text` writes the name of a function that draws, samples or reads the clock anywhere outside its literals,
 *  called, handed by name or bound: each evaluation may answer anew. */
export const writesDrawingName = (text: string): boolean =>
  Array.from(blankedLiterals(text).matchAll(NAME_RUN)).some(([run]) => answersAnew(run) || SAMPLERS.has(run.toUpperCase()));

const CELL_NAME = /^[A-Za-z]{1,3}\d+$/;
const LOGICAL_NAME = /^(TRUE|FALSE)$/i;
const STARTS_WITH_DIGIT = /^\d/;
const NEXT_SIGNIFICANT = /\s*(.)/y;

/** The character after `end` in `blanked`, past spaces; "" at the end. */
function nextCharacter(blanked: string, end: number): string {
  NEXT_SIGNIFICANT.lastIndex = end;
  return NEXT_SIGNIFICANT.exec(blanked)?.[1] ?? "";
}

/** Whether the name run `run` at `at` is one a reader may meet in an argument answering alike: a built-in it calls, a
 *  sheet's name, a cell, a number, a logical, or a name a LET or LAMBDA around it binds. */
function isPlainName(blanked: string, run: string, at: number, scopes: readonly BindingScope[], isBuiltIn: (name: string) => boolean): boolean {
  // A text literal is blanked in place to underscores between its quotes.
  if (blanked[at - 1] === '"') return true;
  const next = nextCharacter(blanked, at + run.length);
  if (next === "(") return isBuiltIn(run.toUpperCase());
  if (next === "!" || STARTS_WITH_DIGIT.test(run)) return true;
  return CELL_NAME.test(run) || LOGICAL_NAME.test(run) || isBoundAt(scopes, run.toUpperCase(), at);
}

/** Whether every name `text` writes outside its literals is a plain one (`isPlainName`); anything else, such as a
 *  workbook function handed by name or a defined name, may answer anew. */
export function writesOnlyPlainNames(text: string, isBuiltIn: (name: string) => boolean): boolean {
  const blanked = blankedLiterals(text);
  const scopes = bindingScopes(text);
  return Array.from(blanked.matchAll(NAME_RUN)).every((match) => isPlainName(blanked, match[0], match.index ?? 0, scopes, isBuiltIn));
}
