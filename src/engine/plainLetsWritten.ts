/**
 * A text with each LET that passes a plain reference by its text alone (plainLetReference.ts) written as that reference,
 * bracketed, in its place: what the text reads once those LETs are taken as the references they pass. PERMITTED only for
 * a LET standing alone as an operand, after nothing, a bracket, a comma or an operator and before nothing, a bracket, a
 * comma or an operator, so the brackets written in hide no token it would run into nor a range operator beside it. Any
 * other LET, and one spaced from its bracket, is left as written. Pure: LET's argument count check is injected.
 */

import { writtenNames, type WrittenName } from "./calledText";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { plainLetReference, type TakesLetArguments } from "./plainLetReference";

const LET_NAME = "LET";
const STANDS_AFTER = /(?:^|[(,+\-*/^&=<>])\s*$/;
const STANDS_BEFORE = /^\s*(?:$|[),+\-*/^&=<>])/;

/** A part of the text and what is written in its place. */
interface Replacement {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** The LET call written at `written` in `text`, as its reference bracketed, or null where it is no such LET. */
function plainLetAt(text: string, blanked: string, written: WrittenName, takes: TakesLetArguments): Replacement | null {
  if (written.isReference || written.name.toUpperCase() !== LET_NAME || written.callOpen !== written.end) return null;
  const close = closingBracket(blanked, written.callOpen);
  if (close < 0 || !STANDS_AFTER.test(blanked.slice(0, written.start)) || !STANDS_BEFORE.test(blanked.slice(close + 1))) return null;
  const reference = plainLetReference(text.slice(written.start, close + 1), takes);
  return reference === null ? null : { start: written.start, end: close + 1, text: `(${reference.trim()})` };
}

/** `text` with each LET passing a plain reference written as that reference in brackets. */
export function withPlainLetsWritten(text: string, takes: TakesLetArguments): string {
  const blanked = blankedLiterals(text);
  const replacements = writtenNames(text).reduce<Replacement[]>((found, written) => {
    const inside = found.some(({ end }) => written.start < end);
    const replacement = inside ? null : plainLetAt(text, blanked, written, takes);
    return replacement === null ? found : [...found, replacement];
  }, []);
  const pieces: string[] = [];
  const from = replacements.reduce((at, { start, end, text: written }) => {
    pieces.push(text.slice(at, start), written);
    return end;
  }, 0);
  pieces.push(text.slice(from));
  return pieces.join("");
}
