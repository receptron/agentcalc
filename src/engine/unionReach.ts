/**
 * Whether a choosing call may answer a union as written, read from its text alone, so a union is looked for only
 * where `unionAnsweredBy` could find one and nothing is calculated for it elsewhere. Pure.
 */

import { isValidName } from "./boundNames";
import { parseLambda, substituteNames, type Binding } from "./nameBinding";
import { isUnion } from "./referenceAreas";
import { callParts } from "./unionCalls";

/** Whether some argument an IF, IFS, CHOOSE, SWITCH or LET call answers with, through any nesting of them, is a
 *  union as written: every argument counts, whatever decides it. False for anything else, IFERROR and IFNA included. */
export function mayAnswerUnion(text: string): boolean {
  if (isUnion(text)) return true;
  const call = callParts(text);
  if (call === null || call.name === "IFERROR" || call.name === "IFNA") return false;
  return call.name === "LET" ? letMayAnswerUnion(call.args) : call.args.some(mayAnswerUnion);
}

/** Whether a LET's calculation may answer a union, each name written in as its value's text, a LAMBDA as a LAMBDA. */
function letMayAnswerUnion(args: string[]): boolean {
  const names = args.slice(0, -1).filter((_, at) => at % 2 === 0);
  if (args.length < 3 || args.length % 2 === 0 || !names.every((name) => isValidName(name))) return false;
  const bindings = names.reduce<Binding[]>((bound, name, at) => {
    const written = substituteNames(args[2 * at + 1] ?? "", bound);
    const lambda = parseLambda(written);
    bound.push(lambda ? { name, lambda } : { name, text: `(${written.trim()})` });
    return bound;
  }, []);
  return mayAnswerUnion(substituteNames(args.at(-1) ?? "", bindings));
}
