/**
 * Whether a formula's text answers alike each time it is evaluated, so that it may be evaluated ahead
 * of the call holding it.
 */

import { blankedLiterals } from "./percentOperator";

// Each answers anew every time it is evaluated (a draw, the clock), so a call holding one is never
// evaluated ahead of the call itself: RAND's draws are counted per formula, and an extra one shifts them.
const ANSWERS_ANEW = new Set(["RAND", "RANDBETWEEN", "RANDARRAY", "NOW", "TODAY"]);
const CALL_NAME = /([A-Za-z_][\w.]*)\s*\(/g;

/** Whether `text` answers alike each time it is evaluated: it calls only built-in functions that do
 *  not answer anew. */
export function evaluatesAlike(text: string, isBuiltIn: (name: string) => boolean): boolean {
  const names = Array.from(blankedLiterals(text).matchAll(CALL_NAME), (match) => (match[1] ?? "").toUpperCase());
  return names.every((name) => isBuiltIn(name) && !ANSWERS_ANEW.has(name));
}
