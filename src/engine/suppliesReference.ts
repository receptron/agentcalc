/**
 * Whether a text, read before anything in it is evaluated, can supply a reference to a range operator: a
 * reference, a call that may name one (`mayNameReference`), an IFERROR or IFNA either argument of which can,
 * or a LET with a plain reference (plainLetReference.ts). Pure: LET's argument count is injected.
 */

import { callParts } from "./unionCalls";
import { mayNameReference } from "./rangeArguments";
import { plainLetReference, type TakesLetArguments } from "./plainLetReference";

const FALLBACK_ARGUMENTS = 2;

/** Whether `text` can supply a reference, read from its text alone. */
export function suppliesReference(text: string, takesLetArguments: TakesLetArguments): boolean {
  const call = callParts(text);
  if (call?.name === "LET") return plainLetReference(text, takesLetArguments) !== null;
  if (call?.name !== "IFERROR" && call?.name !== "IFNA") return mayNameReference(text);
  return call.args.length === FALLBACK_ARGUMENTS && call.args.some((arg) => suppliesReference(arg, takesLetArguments));
}
