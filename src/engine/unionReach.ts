/**
 * Whether a value may answer a union as written, read from its text alone, so a union is looked for only where
 * `unionAnsweredBy` could find one and nothing is calculated for it elsewhere. Pure; it writes no name in, so its
 * work grows with the text, not with what substituting names would build.
 *
 * It answers false only for the forms listed in `reaches`, each of which answers a value; anything else may answer a
 * union and is looked at as before.
 */

import { isValidName } from "./boundNames";
import { parseFunctionArgs } from "./expressionText";
import { switchCases } from "./functions/choose-math";
import { stripOuterParens } from "./outerParens";
import { blankedLiterals } from "./percentOperator";
import { isUnion } from "./referenceAreas";
import { closingBracket } from "./referenceCalls";

/** What each name a LET binds around the text may answer: whether its value may answer a union, asked once. */
type Scope = ReadonlyMap<string, () => boolean>;
type IsBuiltIn = (name: string) => boolean;
interface Call {
  name: string;
  args: string[];
}

const CALL_START = /^([A-Za-z_][\w.]*)\s*\(/;
const CHOOSERS: ReadonlySet<string> = new Set(["IF", "IFS", "CHOOSE", "SWITCH"]);
const VALUE_OPERATOR = /[-+*/^&=<>%]/;
const LITERAL = /^(?:"(?:[^"]|"")*"|[\d.]+(?:E[+-]?\d+)?|TRUE|FALSE|#[A-Z0-9/!?]+|\{.*\})$/is;

/** Whether `text` may answer a union (see the file's note). */
export const mayAnswerUnion = (text: string, isBuiltIn: IsBuiltIn): boolean => reaches(text, new Map(), isBuiltIn);

/** False only for: a call of a built-in function no LET name shadows, other than IF, IFS, CHOOSE, SWITCH and LET (whose
 *  answer is a value; IFERROR and IFNA included, which `unionAnsweredBy` reads no union through); such a chooser or a
 *  LET whose every result is one of these; a LET name whose value is; a literal; an operator's answer. */
function reaches(text: string, scope: Scope, isBuiltIn: IsBuiltIn): boolean {
  const bare = stripOuterParens(text);
  if (isUnion(text) || parseFunctionArgs(bare).length > 1) return true;
  const bound = scope.get(bare.trim().toUpperCase());
  if (bound !== undefined) return bound();
  const call = wholeCall(bare);
  if (call !== null) return callReaches(call, scope, isBuiltIn);
  return isValidName(bare) || !answersValue(bare);
}

/** The call `bare` is as a whole, its name in capitals, or null. */
function wholeCall(bare: string): Call | null {
  const name = CALL_START.exec(bare)?.[1];
  const open = bare.indexOf("(");
  if (name === undefined || closingBracket(blankedLiterals(bare), open) !== bare.length - 1) return null;
  return { name: name.toUpperCase(), args: parseFunctionArgs(bare.slice(open + 1, -1)) };
}

function callReaches(call: Call, scope: Scope, isBuiltIn: IsBuiltIn): boolean {
  if (scope.has(call.name)) return true;
  if (call.name === "LET") return letReaches(call.args, scope, isBuiltIn);
  if (CHOOSERS.has(call.name)) return resultPlaces(call.name, call.args.length).some((at) => reaches(call.args[at] ?? "", scope, isBuiltIn));
  return !isBuiltIn(call.name);
}

/** The places of the arguments IF, IFS, CHOOSE or SWITCH answers with. */
function resultPlaces(name: string, count: number): number[] {
  const places = Array.from({ length: count }, (_, at) => at);
  if (name === "IFS") return places.filter((at) => at % 2 === 1);
  if (name !== "SWITCH") return places.filter((at) => at > 0);
  const { pairs, defaultAt } = switchCases(count);
  return [...pairs.map(({ resultAt }) => resultAt), ...(defaultAt === undefined ? [] : [defaultAt])];
}

/** Whether a LET's calculation may answer a union, each name standing for whether its value may, asked once. A malformed
 *  LET may: it is left to the probe as before. */
function letReaches(args: string[], outer: Scope, isBuiltIn: IsBuiltIn): boolean {
  const names = args.slice(0, -1).filter((_, at) => at % 2 === 0);
  if (args.length < 3 || args.length % 2 === 0 || !names.every((name) => isValidName(name))) return true;
  const scope = names.reduce((bound, name, at) => {
    const before = new Map(bound);
    const asked: { answer?: boolean } = {};
    return bound.set(name.trim().toUpperCase(), () => (asked.answer ??= reaches(args[2 * at + 1] ?? "", before, isBuiltIn)));
  }, new Map(outer));
  return reaches(args.at(-1) ?? "", scope, isBuiltIn);
}

/** Whether `bare` is a literal, or an expression an operator answers at its top level (a value, never a reference). */
function answersValue(bare: string): boolean {
  if (LITERAL.test(bare.trim())) return true;
  const blanked = blankedLiterals(bare);
  const topLevel = [...blanked].reduce<{ depth: number; chars: string[] }>(
    (state, char) => {
      if (char === ")" || char === "}") state.depth -= 1;
      if (state.depth === 0) state.chars.push(char);
      if (char === "(" || char === "{") state.depth += 1;
      return state;
    },
    { depth: 0, chars: [] },
  );
  const written = topLevel.chars.join("");
  return VALUE_OPERATOR.test(written) && !/[\s:!]/.test(written.trim());
}
