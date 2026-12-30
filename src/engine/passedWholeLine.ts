/**
 * Whether a whole-column or whole-row reference (`B:B`, `1:1`) is the reference a call written directly beside a range
 * operator passes to it, as Excel passes the whole line (`LET(x,B:B,x):B3` is `B:B:B3`). Permitted, read from the text
 * alone: the reference is an argument of the call around it, a LET whose plain reference (plainLetReference.ts) is that
 * reference, or an IFERROR or IFNA of two arguments whose first is a plain cell and whose second is that reference; and
 * the call, unbracketed, stands right against a `:` on either side. Anything else is no passed line. Pure: LET's
 * argument count check is injected.
 */

import { isPlainCell, plainLetReference, type TakesLetArguments } from "./plainLetReference";
import { closingBracket } from "./referenceCalls";
import { callParts } from "./unionCalls";

const RANGE_OPERATOR = ":";
const PASSING_CALL_BEFORE = /(?<![\w.$!])(LET|IFERROR|IFNA)$/i;
const FALLBACK_ARGUMENTS = 2;

/** Where the bracket opened before `at` in `code` that nothing before `at` closes stands, or -1 at the top. */
function enclosingOpen(code: string, at: number): number {
  const depth = { value: 0 };
  const open = [...code.slice(0, at)].reverse().findIndex((char) => {
    if (char === ")") depth.value += 1;
    if (char === "(") depth.value -= 1;
    return depth.value < 0;
  });
  return open === -1 ? -1 : at - 1 - open;
}

/** Whether the call `call` passes the reference `reference` it holds as an argument. */
function passes(call: string, reference: string, takesLetArguments: TakesLetArguments): boolean {
  const parts = callParts(call);
  if (parts === null) return false;
  const written = reference.toUpperCase();
  if (parts.name === "LET") return plainLetReference(call, takesLetArguments)?.trim().toUpperCase() === written;
  const [first = "", second = ""] = parts.args;
  return parts.args.length === FALLBACK_ARGUMENTS && isPlainCell(first) && second.trim().toUpperCase() === written;
}

/** Whether the whole reference at `start` to `end` of `code`, text holding no literal, is passed by the call around it
 *  to a range operator written right against that call. */
export function passedBesideRange(code: string, start: number, end: number, takesLetArguments: TakesLetArguments): boolean {
  const open = enclosingOpen(code, start);
  const name = open === -1 ? null : PASSING_CALL_BEFORE.exec(code.slice(0, open));
  const close = open === -1 ? -1 : closingBracket(code, open);
  if (name === null || close === -1) return false;
  const callStart = open - (name[1] ?? "").length;
  const besideRange = code[callStart - 1] === RANGE_OPERATOR || code[close + 1] === RANGE_OPERATOR;
  return besideRange && passes(code.slice(callStart, close + 1), code.slice(start, end), takesLetArguments);
}
