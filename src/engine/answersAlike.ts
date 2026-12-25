/**
 * Whether a formula's text answers alike each time it is evaluated, so that it may be evaluated ahead
 * of the call holding it.
 */

import { blankedLiterals } from "./percentOperator";
import { NAME_CHARACTERS } from "./nameCharacters";
import { samplesUnseeded } from "./streamSeedSlot";
import { bindingScopes, isBoundAt, type BindingScope } from "./bindingScopes";

// Each answers anew every time it is evaluated (a draw, the clock), so a call holding one is never
// evaluated ahead of the call itself: RAND's draws are counted per formula, and an extra one shifts them.
const ANSWERS_ANEW = new Set(["RAND", "RANDBETWEEN", "RANDARRAY", "NOW", "TODAY"]);
const NAME_RUN = new RegExp(`[${NAME_CHARACTERS}]+`, "gu");
const NAME_START = /[\p{L}_]/u;
const OPENS_CALL = /\s*\(/y;

/** The names called in literal-blanked text: each run of name characters followed by `(`, from its first letter or `_`.
 *  Each run is read once, so a long name followed by no `(` costs no more than its length. */
export const calledNames = (blanked: string): string[] => calledNamesAt(blanked).map(({ name }) => name);

/** `calledNames`, each with the offset it starts at. */
export function calledNamesAt(blanked: string): { name: string; start: number }[] {
  return Array.from(blanked.matchAll(NAME_RUN)).flatMap((run) => {
    OPENS_CALL.lastIndex = (run.index ?? 0) + run[0].length;
    const start = run[0].search(NAME_START);
    return start !== -1 && OPENS_CALL.test(blanked) ? [{ name: run[0].slice(start), start: (run.index ?? 0) + start }] : [];
  });
}

/** Whether the function `name` answers anew each time it is called: a draw or the clock. */
export const answersAnew = (name: string): boolean => ANSWERS_ANEW.has(name.toUpperCase());

// The binding scopes of the text last asked about, so a walk over one text's calls computes them once.
const lastScopes: { blanked: string; scopes: readonly BindingScope[] | undefined } = { blanked: "", scopes: undefined };

function scopesOf(blanked: string): readonly BindingScope[] {
  if (lastScopes.blanked !== blanked || lastScopes.scopes === undefined) Object.assign(lastScopes, { blanked, scopes: bindingScopes(blanked) });
  return lastScopes.scopes ?? [];
}

/** Whether the name written at `start` in literal-blanked text answers anew: `answersAnew`, or, called there with its
 *  `(` right after it (as the evaluator dispatches it) and bound by no LET or LAMBDA call around it in this text, a
 *  sampler (SAMPLE, RANDOM.DRAW, LHS) whose seed is left out, drawn from the stream. */
export function callAnswersAnew(blanked: string, name: string, start: number): boolean {
  if (answersAnew(name)) return true;
  const open = start + name.length;
  if (blanked[open] !== "(" || !samplesUnseeded(name, blanked, open)) return false;
  return !isBoundAt(scopesOf(blanked), name.toUpperCase(), start);
}

/** Whether `text` answers alike each time it is evaluated: it calls only built-in functions that do
 *  not answer anew. */
export function evaluatesAlike(text: string, isBuiltIn: (name: string) => boolean): boolean {
  const blanked = blankedLiterals(text);
  return calledNamesAt(blanked).every(({ name, start }) => isBuiltIn(name.toUpperCase()) && !callAnswersAnew(blanked, name, start));
}
