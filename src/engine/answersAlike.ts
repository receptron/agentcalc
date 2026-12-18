/**
 * Whether a formula's text answers alike each time it is evaluated, so that it may be evaluated ahead
 * of the call holding it.
 */

import { blankedLiterals } from "./percentOperator";
import { NAME_SOURCE } from "./nameCharacters";

// Each answers anew every time it is evaluated (a draw, the clock), so a call holding one is never
// evaluated ahead of the call itself: RAND's draws are counted per formula, and an extra one shifts them.
const ANSWERS_ANEW = new Set(["RAND", "RANDBETWEEN", "RANDARRAY", "NOW", "TODAY"]);
// Each draws its seed from the cell's stream when it is left out. Not yet in ANSWERS_ANEW: a read ahead declined
// there reads a range end otherwise (`COUNTBLANK(A1:RAND())` is 0, not #VALUE!), so adding them changes answers.
const SEEDED_FROM_STREAM = new Set(["SAMPLE", "LHS", "RANDOM.DRAW"]);
const CALL_NAME = new RegExp(String.raw`(${NAME_SOURCE})\s*\(`, "gu");

/** Whether the built-in named `name` (upper case) answers anew each time it is evaluated. */
export const answersAnew = (name: string): boolean => ANSWERS_ANEW.has(name) || SEEDED_FROM_STREAM.has(name);

/** Whether `text` answers alike each time it is evaluated: it calls only built-in functions that do
 *  not answer anew. */
export function evaluatesAlike(text: string, isBuiltIn: (name: string) => boolean): boolean {
  const names = Array.from(blankedLiterals(text).matchAll(CALL_NAME), (match) => (match[1] ?? "").toUpperCase());
  return names.every((name) => isBuiltIn(name) && !ANSWERS_ANEW.has(name));
}
