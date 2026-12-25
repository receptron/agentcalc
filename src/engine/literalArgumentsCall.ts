/**
 * Whether a call is written with number and logical literals only, or arguments left out (`RANDARRAY(1,1)`, `SEQUENCE(1)`,
 * `RANDARRAY()`): such a call is lifted over nothing, so it answers alike whether a one-cell table's shape is kept or not.
 * A reference, array or call in an argument can be lifted over where the shape is kept and read whole where it is not
 * (`SEQUENCE({2})`). Text is refused too, on purpose: it costs only a second calculation, never an answer.
 */
import { parseFunctionArgs } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";

const CALLED = /^[A-Z_][\w.]*\(/i;
const NUMBER_OR_LOGICAL = /^(?:[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:E[-+]?\d+)?|TRUE|FALSE|)$/i;

export function hasLiteralArgumentsOnly(call: string): boolean {
  const written = call.trim();
  const open = written.indexOf("(");
  if (!CALLED.test(written) || closingBracket(blankedLiterals(written), open) !== written.length - 1) return false;
  return parseFunctionArgs(written.slice(open + 1, -1)).every((arg) => NUMBER_OR_LOGICAL.test(arg.trim()));
}
