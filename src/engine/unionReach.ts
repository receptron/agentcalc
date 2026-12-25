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
import { closingBracket } from "./referenceCalls";
import { isSoleReference } from "./spillCandidate";
import { isLoneLiteral } from "./stringLiterals";

type IsBuiltIn = (name: string) => boolean;
/** The names one LET binds, in capitals, each with whether its value may answer a union (asked once), and the scope
 *  around the LET. */
interface Frame {
  keys: string[];
  answers: (() => boolean)[];
  outer: Scope | null;
}
/** The names visible at a place: the first `visible` names of a LET, then those around it. */
interface Scope {
  frame: Frame;
  visible: number;
}
/** What a reading may still spend: past its budget a text answers true, and the probe decides as before. */
interface Walk {
  isBuiltIn: IsBuiltIn;
  stepsLeft: number;
}
interface Call {
  name: string;
  args: string[];
}

const CALL_START = /^([A-Za-z_][\w.]*)\s*\(/;
const CHOOSERS: ReadonlySet<string> = new Set(["IF", "IFS", "CHOOSE", "SWITCH"]);
const VALUE_OPERATOR = /[-+*/^&=<>%]/;
const ORDINARY_NAME = /^[A-Za-z_][A-Za-z0-9_.]*$/;
const WRITTEN_AS_OTHER = new Set(["LAMBDA", "TRUE", "FALSE"]);
// The texts one reading looks at before it gives up; a formula this wide is probed as before.
const MOST_STEPS = 1000;
const LEADING_BRACKETS = /^[(\s]*/;
const LITERAL = /^(?:[\d.]+(?:E[+-]?\d+)?|TRUE|FALSE|#[A-Z0-9/!?]+|\{.*\})$/is;

/** Whether `text` may answer a union (see the file's note). */
export function mayAnswerUnion(text: string, isBuiltIn: IsBuiltIn): boolean {
  try {
    return reaches(text, null, { isBuiltIn, stepsLeft: MOST_STEPS });
  } catch {
    // A text deep enough to exhaust a parser's stack is left to the probe, which answers it as before.
    return true;
  }
}

/** False only for: an empty argument; a single reference; a call of a built-in function no LET name shadows, other than IF, IFS,
 *  CHOOSE, SWITCH and LET (whose answer is a value; IFERROR and IFNA included, which `unionAnsweredBy` reads no union
 *  through); such a chooser, or a LET binding only ordinary names (see `bindsOrdinaryName`), whose every result is one
 *  of these; a LET name whose value is; a literal; an expression an operator answers at its top level. */
function reaches(text: string, scope: Scope | null, walk: Walk): boolean {
  // Each bracket stripped from around the text is a step: stripping rescans what is left.
  walk.stepsLeft -= 1 + (LEADING_BRACKETS.exec(text)?.[0].replace(/\s/g, "").length ?? 0);
  if (walk.stepsLeft < 0) return true;
  const bare = stripOuterParens(text);
  if (parseFunctionArgs(bare).length > 1) return true;
  const bound = lookUp(scope, bare.trim().toUpperCase());
  if (bound !== undefined) return bound();
  if (bare.trim() === "" || isPlainReference(bare)) return false;
  const call = wholeCall(bare);
  if (call !== null) return callReaches(call, scope, walk);
  return isValidName(bare) || !answersValue(bare);
}

/** Whether `bare` is a single reference written without brackets, which is no name: a text with a bracket outside
 *  quotes is never handed to the range parser, whose recursion a deep expression could exhaust. */
const isPlainReference = (bare: string): boolean => !/[()]/.test(blankedLiterals(bare)) && isSoleReference(bare) && !isValidName(bare);

/** The call `bare` is as a whole, its name in capitals, or null. */
function wholeCall(bare: string): Call | null {
  const name = CALL_START.exec(bare)?.[1];
  const open = bare.indexOf("(");
  if (name === undefined || closingBracket(blankedLiterals(bare), open) !== bare.length - 1) return null;
  return { name: name.toUpperCase(), args: parseFunctionArgs(bare.slice(open + 1, -1)) };
}

/** Whether a name is bound around the text, and what it answers: found without recursing along the names of one LET. */
function lookUp(scope: Scope | null, key: string): (() => boolean) | undefined {
  if (scope === null) return undefined;
  const at = scope.visible === 0 ? -1 : scope.frame.keys.lastIndexOf(key, scope.visible - 1);
  return at === -1 ? lookUp(scope.frame.outer, key) : scope.frame.answers[at];
}

function callReaches(call: Call, scope: Scope | null, walk: Walk): boolean {
  if (lookUp(scope, call.name) !== undefined) return true;
  if (call.name === "LET") return letReaches(call.args, scope, walk);
  if (CHOOSERS.has(call.name)) return resultPlaces(call.name, call.args.length).some((at) => reaches(call.args[at] ?? "", scope, walk));
  return !walk.isBuiltIn(call.name);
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
function letReaches(args: string[], outer: Scope | null, walk: Walk): boolean {
  const names = args.slice(0, -1).filter((_, at) => at % 2 === 0);
  if (args.length < 3 || args.length % 2 === 0 || !names.every((name) => bindsOrdinaryName(name, walk.isBuiltIn))) return true;
  const frame: Frame = { keys: names.map((name) => name.trim().toUpperCase()), answers: [], outer };
  names.forEach((_, at) => {
    const asked: { answer?: boolean } = {};
    frame.answers.push(() => (asked.answer ??= reaches(args[2 * at + 1] ?? "", { frame, visible: at }, walk)));
  });
  return reaches(args.at(-1) ?? "", { frame, visible: names.length }, walk);
}

/** Whether a LET binding `name` leaves the text the resolver writes in readable as written: a valid ASCII name that no
 *  function, LAMBDA or logical value is spelt as, so no value written in for another name is captured by it. */
const bindsOrdinaryName = (name: string, isBuiltIn: IsBuiltIn): boolean => {
  const upper = name.trim().toUpperCase();
  return isValidName(name) && ORDINARY_NAME.test(name.trim()) && !WRITTEN_AS_OTHER.has(upper) && !isBuiltIn(upper);
};

/** Whether `bare` is a literal, or an expression an arithmetic, comparison or `&` operator answers at its top level: the
 *  reference operators bind tighter, so its answer is a value, never a reference. */
function answersValue(bare: string): boolean {
  if (isLoneLiteral(bare.trim()) || LITERAL.test(bare.trim())) return true;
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
  return VALUE_OPERATOR.test(topLevel.chars.join(""));
}
