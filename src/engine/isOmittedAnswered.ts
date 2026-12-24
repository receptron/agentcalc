/**
 * ISOMITTED reads its argument's text alone: it is TRUE only where that text is an omitted LAMBDA parameter. An
 * argument that names nothing a binding may replace can never become one, so its text is replaced by an inert `0`
 * before anything reads the formula ahead: nothing in it is calculated, chosen or read as a reference, and the call
 * itself stays, answering FALSE as before to whatever reads it.
 */

import { closingBrackets } from "./referenceCalls";
import { parseFunctionArgs } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
import { followsNameCharacter } from "./nameCharacters";
import { isBareName, writtenNames, type WrittenName } from "./calledText";
import { OMITTED_ARGUMENT } from "./boundNames";

// ASCII case only, as function names are matched; the bracket right after the name, as a call is written.
const ISOMITTED_CALL = /ISOMITTED\(/gi;
const INERT_ARGUMENT = "0";
const DOLLAR = "$";
// Calls that bind names, or the engine's own forms of them, may hand the argument an omitted parameter.
const BINDING_CALL = /^(?:LET|LAMBDA)(?:\.|$)/i;

/** What may stand in an argument no binding can reach: the built-ins whose calls bind no name, and, where the
 *  formula binds none (`bindsNames` false), such a built-in handed by its name alone. */
export interface FixedNames {
  readonly isBuiltIn: (name: string) => boolean;
  readonly bindsNames: boolean;
}

/** Whether `name` is a built-in whose call binds no name. */
const isFixedCall = (name: string, fixed: FixedNames): boolean => fixed.isBuiltIn(name) && !BINDING_CALL.test(name);

/** Whether a name written in the argument is one no binding can replace. */
const isFixedName = (written: WrittenName, fixed: FixedNames): boolean =>
  isBareName(written) ? !fixed.bindsNames && isFixedCall(written.name, fixed) : written.callOpen === -1 || isFixedCall(written.name, fixed);

/** Whether ISOMITTED given `args` answers FALSE however its formula's names are bound: one written argument that
 *  holds no name a binding may replace and not the omitted parameter. */
export function answersFalseAhead(args: readonly string[], fixed: FixedNames): boolean {
  const [only, ...rest] = args;
  if (only === undefined || rest.length > 0 || only.trim() === "") return false;
  if (only.toUpperCase().includes(OMITTED_ARGUMENT.slice(0, -1))) return false;
  return writtenNames(only).every((written) => isFixedName(written, fixed));
}

// A LET or LAMBDA call, whose names its body then reads; a name spelled ISOMITTED and not called is one such name.
const BINDS_A_NAME = /(?:LET|LAMBDA)\(/gi;
const BARE_ISOMITTED = /ISOMITTED(?!\()/gi;

/** Whether `pattern` matches `blanked` where a name starts. */
const startsAName = (blanked: string, pattern: RegExp): boolean =>
  Array.from(blanked.matchAll(pattern)).some((match) => !followsNameCharacter(blanked, match.index));

/** The argument spans, open bracket to close, of the ISOMITTED calls in `blanked` whose argument decides FALSE,
 *  outermost first and none inside another. */
function answeredSpans(formula: string, blanked: string, fixed: FixedNames): [number, number][] {
  const closes = closingBrackets(blanked);
  const spans: [number, number][] = [];
  Array.from(blanked.matchAll(ISOMITTED_CALL)).forEach((match) => {
    const open = match.index + match[0].length - 1;
    const close = closes[open] ?? -1;
    const isCall = !followsNameCharacter(blanked, match.index) && blanked[match.index - 1] !== DOLLAR;
    if (close === -1 || !isCall || open < (spans.at(-1)?.[1] ?? -1)) return;
    if (answersFalseAhead(parseFunctionArgs(formula.slice(open + 1, close)), fixed)) spans.push([open, close]);
  });
  return spans;
}

/** `formula` with the argument of every ISOMITTED call that decides FALSE replaced by an inert `0`. */
export function withIsOmittedAnswered(formula: string, isBuiltIn: (name: string) => boolean): string {
  if (!/ISOMITTED\(/i.test(formula)) return formula;
  const blanked = blankedLiterals(formula);
  if (startsAName(blanked, BARE_ISOMITTED)) return formula;
  const pieces: string[] = [];
  const fixed = { isBuiltIn, bindsNames: startsAName(blanked, BINDS_A_NAME) };
  const end = answeredSpans(formula, blanked, fixed).reduce((from, [open, close]) => {
    pieces.push(formula.slice(from, open + 1), INERT_ARGUMENT);
    return close;
  }, 0);
  pieces.push(formula.slice(end));
  return pieces.join("");
}
