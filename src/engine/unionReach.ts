/**
 * Whether a value may answer a union as written, read from its text alone, so a union is looked for only where
 * `unionAnsweredBy` could find one and nothing is calculated for it elsewhere. Pure; it writes no name in, so its
 * work grows with the text, not with what substituting names would build.
 */

import { isValidName } from "./boundNames";
import { writtenNames } from "./calledText";
import { parseFunctionArgs } from "./expressionText";
import { switchCases } from "./functions/choose-math";
import { stripOuterParens } from "./outerParens";
import { blankedLiterals } from "./percentOperator";
import { isUnion } from "./referenceAreas";
import { callParts } from "./unionCalls";

/** What each name a LET binds around the text may answer: whether its value may answer a union, asked once. */
type Scope = ReadonlyMap<string, () => boolean>;

/** Whether `text` may answer a union: one written, a bracketed list of several pieces (`(u,C1)`), a result argument of an
 *  IF, IFS, CHOOSE or SWITCH that may, a LET's calculation that may, a name bound to a value that may or bound nowhere
 *  here, or a call of a name a LET binds or no built-in function has. False for anything else: a built-in call,
 *  an operator's answer, IFERROR and IFNA, which `unionAnsweredBy` reads no union through. */
export function mayAnswerUnion(text: string, isBuiltIn: (name: string) => boolean): boolean {
  return reaches(text, new Map(), isBuiltIn);
}

function reaches(text: string, scope: Scope, isBuiltIn: (name: string) => boolean): boolean {
  if (isUnion(text) || isBracketedList(text)) return true;
  const call = callParts(text);
  if (call !== null) return chosenReaches(call, scope, isBuiltIn);
  const bare = stripOuterParens(text);
  if (isValidName(bare)) return scope.get(bare.toUpperCase())?.() ?? true;
  return callsUnknown(bare, (name) => isBuiltIn(name) && !scope.has(name));
}

/** Whether `text` is a bracketed list of two pieces or more, which reads as a union when its pieces are references. */
function isBracketedList(text: string): boolean {
  const inner = stripOuterParens(text);
  return inner !== text.trim() && parseFunctionArgs(inner).length > 1;
}

/** Whether a choosing call or a LET may answer a union through what it answers. */
function chosenReaches(call: { name: string; args: string[] }, scope: Scope, isBuiltIn: (name: string) => boolean): boolean {
  if (call.name === "LET") return letReaches(call.args, scope, isBuiltIn);
  return resultPlaces(call.name, call.args.length).some((at) => reaches(call.args[at] ?? "", scope, isBuiltIn));
}

/** The places of the arguments a choosing call answers with: none for IFERROR and IFNA, which no union is read through. */
function resultPlaces(name: string, count: number): number[] {
  const places = Array.from({ length: count }, (_, at) => at);
  if (name === "IF") return places.filter((at) => at > 0);
  if (name === "IFS") return places.filter((at) => at % 2 === 1);
  if (name === "CHOOSE") return places.filter((at) => at > 0);
  if (name !== "SWITCH") return [];
  const { pairs, defaultAt } = switchCases(count);
  return [...pairs.map(({ resultAt }) => resultAt), ...(defaultAt === undefined ? [] : [defaultAt])];
}

/** Whether a LET's calculation may answer a union, each name standing for whether its value may, asked once. */
function letReaches(args: string[], outer: Scope, isBuiltIn: (name: string) => boolean): boolean {
  const scope = new Map(outer);
  args.slice(0, -1).forEach((name, at) => {
    if (at % 2 === 1) return;
    const before = new Map(scope);
    const asked: { answer?: boolean } = {};
    scope.set(name.trim().toUpperCase(), () => (asked.answer ??= reaches(args[at + 1] ?? "", before, isBuiltIn)));
  });
  return reaches(args.at(-1) ?? "", scope, isBuiltIn);
}

/** Whether `text` calls a name `isBuiltIn` refuses (none, or one a LET binds), or calls what a call answers (`LAMBDA(…)(1)`). */
function callsUnknown(text: string, isBuiltIn: (name: string) => boolean): boolean {
  const blanked = blankedLiterals(text);
  const unknown = writtenNames(blanked).some(({ name, callOpen, isReference }) => callOpen !== -1 && !isReference && !isBuiltIn(name.toUpperCase()));
  return unknown || /\)\s*\(/.test(blanked);
}
