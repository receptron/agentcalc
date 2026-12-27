/**
 * Whether a formula's text answers a value, never a reference, so an error it answers was calculated rather than read
 * from a cell. Only these forms are permitted, outer brackets aside:
 * - a text writing no reference at all (`answersNoReference`);
 * - a text answering a value by its grammar (`answersValueByGrammar`: an operator, or a call answering no reference);
 * - a choice (IF, IFS, CHOOSE, SWITCH, IFERROR, IFNA), its bracket touching its name, every answer of which is one;
 * - SINGLE, its bracket touching its name, or `@` before an operand, around one.
 * Anything else is refused, some texts answering only values included. Pure: which names are built in is injected.
 */

import { answersNoReference } from "./drawnChoiceText";
import { answersValueByGrammar } from "./valueGrammar";
import { callParts } from "./unionCalls";
import { stripOuterParens } from "./outerParens";
import { closingBracket } from "./referenceCalls";
import { blankedLiterals } from "./percentOperator";
import { parseFunctionArgs } from "./expressionText";

type AnswerPlaces = (args: readonly string[]) => readonly string[];

const everyOtherFrom =
  (first: number): AnswerPlaces =>
  (args) =>
    args.filter((_, at) => at >= first && (at - first) % 2 === 0);

// SWITCH answers each case's result and, after an odd count of the rest, the default.
const switchAnswers: AnswerPlaces = (args) => [...everyOtherFrom(2)(args), ...(args.length % 2 === 0 ? args.slice(-1) : [])];

const ANSWER_PLACES: Readonly<Record<string, AnswerPlaces>> = {
  IF: (args) => args.slice(1),
  IFS: everyOtherFrom(1),
  CHOOSE: (args) => args.slice(1),
  SWITCH: switchAnswers,
  IFERROR: (args) => args,
  IFNA: (args) => args,
};

const CALL_TOUCHING_BRACKET = /^[A-Za-z.]+\(/;

/** The answers of the choice `text` is, whole, written as a call; null for anything else. */
function choiceAnswers(text: string): readonly string[] | null {
  const inner = stripOuterParens(text.trim()).trim();
  const call = CALL_TOUCHING_BRACKET.test(inner) ? callParts(inner) : null;
  const places = call === null ? undefined : ANSWER_PLACES[call.name];
  return call === null || places === undefined ? null : places(call.args);
}

const SINGLE_CALL = /^SINGLE\(/i;
const AT_SIGN = "@";

/** The operand SINGLE or `@` is written around, when `text` is one whole; null for anything else. */
function singleOperand(text: string): string | null {
  const inner = stripOuterParens(text.trim()).trim();
  if (inner.startsWith(AT_SIGN)) return inner.slice(AT_SIGN.length);
  const open = SINGLE_CALL.exec(inner)?.[0].length ?? 0;
  const whole = open > 0 && closingBracket(blankedLiterals(inner), open - 1) === inner.length - 1;
  const args = whole ? parseFunctionArgs(inner.slice(open, -1)) : null;
  return args?.length === 1 ? (args[0] ?? null) : null;
}

/** Whether `text` answers a value, never a reference, by the permitted forms above. */
export function answersOnlyValues(text: string, isPublicBuiltIn: (name: string) => boolean): boolean {
  if (answersNoReference(text, isPublicBuiltIn) || answersValueByGrammar(text, isPublicBuiltIn)) return true;
  const operand = singleOperand(text);
  if (operand !== null) return operand.trim() !== "" && answersOnlyValues(operand, isPublicBuiltIn);
  const answers = choiceAnswers(text);
  return answers !== null && answers.length > 0 && answers.every((answer) => answer.trim() === "" || answersOnlyValues(answer, isPublicBuiltIn));
}
