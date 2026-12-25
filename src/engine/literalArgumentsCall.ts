/**
 * Whether a call is written with literal arguments only (`RANDARRAY(1,1)`, `SEQUENCE(1)`, `RANDARRAY()`): such a call is
 * lifted over nothing, so it answers alike whether a one-cell table's shape is kept or not. A reference, array or call in
 * an argument can be lifted over where the shape is kept and read whole where it is not (`SEQUENCE({2})`).
 */
import { parseFunctionArgs } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { isLoneLiteral } from "./stringLiterals";

const CALLED = /^[A-Z_][\w.]*\(/i;
const NUMBER_OR_LOGICAL = /^(?:[-+]?(?:\d+\.?\d*|\.\d+)(?:E[-+]?\d+)?|TRUE|FALSE|)$/i;

/** A number, logical value or text literal, in the evaluator's form (`"a\"b"`), or an argument left out. */
const isLiteral = (arg: string): boolean => NUMBER_OR_LOGICAL.test(arg) || (arg.startsWith('"') && isLoneLiteral(arg));

export function hasLiteralArgumentsOnly(call: string): boolean {
  const written = call.trim();
  const open = written.indexOf("(");
  if (!CALLED.test(written) || closingBracket(blankedLiterals(written), open) !== written.length - 1) return false;
  return parseFunctionArgs(written.slice(open + 1, -1)).every((arg) => isLiteral(arg.trim()));
}
