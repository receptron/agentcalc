import { parseFunctionArgs } from "./expressionText";
import { FUNCTION_NAME_SOURCE } from "./functionName";
import { readAheadKey } from "./readAheadValues";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";

const WHOLE_CALL = new RegExp(`^(${FUNCTION_NAME_SOURCE})\\((.*)\\)$`, "is");

/** A key kept for the call `name(argsStr)` renamed for the same call rewritten as `rewritten`, argument by argument;
 *  any other key, or a rewrite that changed the name or the count of arguments, as it is. */
export function rekeyedCall(name: string, argsStr: string, rewritten: string): (key: string) => string {
  const text = rewritten.trim();
  const [, rewrittenName = "", rewrittenArgs = ""] = text.match(WHOLE_CALL) ?? [];
  const [args, after] = [parseFunctionArgs(argsStr), parseFunctionArgs(rewrittenArgs)];
  const wholeCall = closingBracket(blankedLiterals(text), rewrittenName.length) === text.length - 1;
  if (!wholeCall || rewrittenName.toUpperCase() !== name.toUpperCase() || after.length !== args.length) return (key) => key;
  const renamed = new Map(args.map((_, at) => [readAheadKey(name, args, at), readAheadKey(name, after, at)]));
  return (key) => renamed.get(key) ?? key;
}
