/**
 * Whether a formula's text answers alike each time it is evaluated, so that it may be evaluated ahead
 * of the call holding it.
 */

import { blankedLiterals } from "./percentOperator";
import { NAME_CHARACTERS } from "./nameCharacters";
import { isBareName, writtenNames } from "./calledText";
import { bindingScopes, isBoundAt } from "./bindingScopes";

// Each answers anew every time it is evaluated (a draw, the clock), so a call holding one is never
// evaluated ahead of the call itself: RAND's draws are counted per formula, and an extra one shifts them.
const ANSWERS_ANEW = new Set(["RAND", "RANDBETWEEN", "RANDARRAY", "NOW", "TODAY"]);
const NAME_RUN = new RegExp(`[${NAME_CHARACTERS}]+`, "gu");
const NAME_START = /[\p{L}_]/u;
const OPENS_CALL = /\s*\(/y;

/** The names called in literal-blanked text: each run of name characters followed by `(`, from its first letter or `_`.
 *  Each run is read once, so a long name followed by no `(` costs no more than its length. */
export function calledNames(blanked: string): string[] {
  return Array.from(blanked.matchAll(NAME_RUN)).flatMap((run) => {
    OPENS_CALL.lastIndex = (run.index ?? 0) + run[0].length;
    const start = run[0].search(NAME_START);
    return start !== -1 && OPENS_CALL.test(blanked) ? [run[0].slice(start)] : [];
  });
}

/** Whether the function `name` answers anew each time it is called: a draw or the clock. */
export const answersAnew = (name: string): boolean => ANSWERS_ANEW.has(name.toUpperCase());

/** Whether `text` answers alike each time it is evaluated: it calls only built-in functions that do
 *  not answer anew. */
export function evaluatesAlike(text: string, isBuiltIn: (name: string) => boolean): boolean {
  const names = calledNames(blankedLiterals(text)).map((name) => name.toUpperCase());
  return names.every((name) => isBuiltIn(name) && !ANSWERS_ANEW.has(name));
}

/** Whether `text` hands a function that answers anew to a helper by name (`REDUCE(1,{100},RANDBETWEEN)`), which
 *  `evaluatesAlike` does not see; a name a LET or LAMBDA binds there is its own value, no function's. */
export function handsDrawByName(text: string): boolean {
  const scopes = bindingScopes(text);
  return writtenNames(text).some(
    (written) => isBareName(written) && answersAnew(written.name) && !isBoundAt(scopes, written.name.toUpperCase(), written.start),
  );
}
