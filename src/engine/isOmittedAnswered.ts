/**
 * ISOMITTED reads its argument's text alone: it is TRUE only where a binding has written an omitted LAMBDA parameter
 * there. In a text being evaluated that binds no name (no LET or LAMBDA, nor the engine's forms of them, which is also
 * where the omitted parameter is written) no argument can be one, so each call's one argument is replaced by an inert
 * `0` before anything reads the text ahead: nothing in it is calculated, chosen or read as a reference, and the call
 * stays, answering FALSE as before to whatever reads it. A text that still binds a name is read as before.
 */

import { blankedLiterals } from "./percentOperator";
import { followsNameCharacter } from "./nameCharacters";

// ASCII case only, as function names are matched; the bracket right after the name, as a call is written.
const ISOMITTED_CALL = /ISOMITTED\(/gi;
// LET, LAMBDA and the engine's forms of them (LAMBDA.OMITTED, LAMBDA.APPLY, LET.VALUE, …), called, with the space the binder accepts.
const BINDING_CALL = /(?:LET|LAMBDA)(?:\.[A-Z.]*)?\s*\(/gi;
const INERT_ARGUMENT = "0";
const DOLLAR = "$";
const OPENS = new Set(["(", "{"]);
const CLOSES = new Set([")", "}"]);

/** Whether `pattern` matches `blanked` where a name starts. */
const startsAName = (blanked: string, pattern: RegExp): boolean =>
  Array.from(blanked.matchAll(pattern)).some((match) => !followsNameCharacter(blanked, match.index));

interface BracketSpan {
  readonly close: number;
  readonly isOneArgument: boolean;
}

/** Each `(` of `blanked` with its `)` and whether it holds one argument (no comma at its own depth): one pass over
 *  code units, `{` nesting too so an array constant's commas are its own. */
export function bracketSpans(blanked: string): ReadonlyMap<number, BracketSpan> {
  const spans = new Map<number, BracketSpan>();
  const open: { at: number; commas: number }[] = [];
  blanked.split("").forEach((char, at) => {
    const top = open.at(-1);
    if (OPENS.has(char)) open.push({ at, commas: 0 });
    else if (char === "," && top !== undefined) top.commas += 1;
    else if (CLOSES.has(char) && open.pop() !== undefined && top !== undefined && char === ")" && blanked[top.at] === "(") {
      spans.set(top.at, { close: at, isOneArgument: top.commas === 0 });
    }
  });
  return spans;
}

/** The argument spans, open bracket to close, of the ISOMITTED calls written as calls and given one written argument,
 *  none inside another. */
function answeredSpans(blanked: string): [number, number][] {
  const brackets = bracketSpans(blanked);
  const spans: [number, number][] = [];
  Array.from(blanked.matchAll(ISOMITTED_CALL)).forEach((match) => {
    const open = match.index + match[0].length - 1;
    const span = brackets.get(open);
    const isCall = !followsNameCharacter(blanked, match.index) && blanked[match.index - 1] !== DOLLAR;
    if (span === undefined || !isCall || !span.isOneArgument || open < (spans.at(-1)?.[1] ?? -1)) return;
    if (blanked.slice(open + 1, span.close).trim() !== "") spans.push([open, span.close]);
  });
  return spans;
}

/** `formula` with the argument of every ISOMITTED call given one written argument replaced by an inert `0`, where the
 *  text binds no name. */
export function withIsOmittedAnswered(formula: string): string {
  if (!/ISOMITTED\(/i.test(formula)) return formula;
  const blanked = blankedLiterals(formula);
  // Upper-cased as the marker reader does, so a dotless ı in LAMBDA.OMıTTED still counts as a binding.
  if (startsAName(blanked.toUpperCase(), BINDING_CALL)) return formula;
  const pieces: string[] = [];
  const end = answeredSpans(blanked).reduce((from, [open, close]) => {
    pieces.push(formula.slice(from, open + 1), INERT_ARGUMENT);
    return close;
  }, 0);
  pieces.push(formula.slice(end));
  return pieces.join("");
}
