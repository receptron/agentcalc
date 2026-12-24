import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { callInBrackets } from "./bracketedCall";
import { parseFunctionArgs } from "./expressionText";

/** Where each argument of the one call `call` (`NAME(a, b)`) starts in its text, past the spaces before one written; null when
 *  `call` is not one call and nothing after it. The arguments are those `parseFunctionArgs` splits, found in order, so a
 *  place here is always the place of the argument a choice is evaluated with. */
export function argumentStarts(call: string): number[] | null {
  const open = blankedLiterals(call).indexOf("(");
  if (open < 1 || closingBracket(blankedLiterals(call), open) !== call.length - 1) return null;
  const written = call.slice(open + 1, -1);
  const cursor = { at: 0 };
  return parseFunctionArgs(written).map((argument) => {
    const start = written.indexOf(argument, cursor.at);
    cursor.at = written.indexOf(",", start + argument.length) + 1;
    return open + 1 + start;
  });
}

/** A deciding argument's whole call and where it starts in `written`, the argument without its spaces: the argument
 *  itself when it is one call, or the call its brackets wrap (`((SEQUENCE(2)))`); null for anything else. */
export function wholeCallIn(written: string): { offset: number; call: string } | null {
  if (argumentStarts(written) !== null) return { offset: 0, call: written };
  const inner = callInBrackets(written);
  return inner !== null && argumentStarts(inner) !== null ? { offset: written.indexOf(inner), call: inner } : null;
}
