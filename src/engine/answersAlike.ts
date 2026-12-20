/**
 * Whether a formula's text answers alike each time it is evaluated, so that it may be evaluated ahead
 * of the call holding it.
 */

import { blankedLiterals } from "./percentOperator";
import { NAME_CHARACTERS } from "./nameCharacters";

// Each answers anew every time it is evaluated (a draw, the clock), so a call holding one is never
// evaluated ahead of the call itself: RAND's draws are counted per formula, and an extra one shifts them.
const ANSWERS_ANEW = new Set(["RAND", "RANDBETWEEN", "RANDARRAY", "NOW", "TODAY"]);
const NAME_RUN = new RegExp(`[${NAME_CHARACTERS}]+`, "gu");
const NAME_START = /[\p{L}_]/u;
const OPENS_CALL = /\s*\(/y;
const NAMES_SHEET = /!/y;

/** How a name is written: called (`(` follows), naming a sheet (`!` follows) or alone. */
type NameUse = "called" | "sheet" | "alone";

/** Each name in literal-blanked text, from its first letter or `_`, and how it is used. Each run of name characters is
 *  read once, so a long name costs no more than its length. */
function namesWritten(blanked: string): { readonly name: string; readonly use: NameUse }[] {
  return Array.from(blanked.matchAll(NAME_RUN)).flatMap((run) => {
    const start = run[0].search(NAME_START);
    return start === -1 ? [] : [{ name: run[0].slice(start), use: useAfter(blanked, (run.index ?? 0) + run[0].length) }];
  });
}

/** How the name ending at `end` of `blanked` is used, read from what follows it. */
function useAfter(blanked: string, end: number): NameUse {
  [OPENS_CALL.lastIndex, NAMES_SHEET.lastIndex] = [end, end];
  if (OPENS_CALL.test(blanked)) return "called";
  return NAMES_SHEET.test(blanked) ? "sheet" : "alone";
}

/** The names called in literal-blanked text: each run of name characters followed by `(`, from its first letter or `_`. */
export const calledNames = (blanked: string): string[] => namesWritten(blanked).flatMap(({ name, use }) => (use === "called" ? [name] : []));

/** The names written alone in literal-blanked text, neither called nor naming a sheet, as a function handed by name to a
 *  helper (`MAP(A1:A2,RAND)`). */
export const namesWrittenAlone = (blanked: string): string[] => namesWritten(blanked).flatMap(({ name, use }) => (use === "alone" ? [name] : []));

/** Whether the function `name` answers anew each time it is called: a draw or the clock. */
export const answersAnew = (name: string): boolean => ANSWERS_ANEW.has(name.toUpperCase());

/** Whether `text` answers alike each time it is evaluated: it calls only built-in functions that do
 *  not answer anew. */
export function evaluatesAlike(text: string, isBuiltIn: (name: string) => boolean): boolean {
  const names = calledNames(blankedLiterals(text)).map((name) => name.toUpperCase());
  return names.every((name) => isBuiltIn(name) && !ANSWERS_ANEW.has(name));
}
