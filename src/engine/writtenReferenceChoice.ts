// Whether a text answers only references written in it: a sole reference, or a choice each of whose answers does. A
// catcher is not one: the answer it falls back to is decided again when the reference is read.

import { stripOuterParens } from "./outerParens";
import { isSoleReference } from "./spillCandidate";
import { callParts } from "./unionCalls";

// A name spaced from its parenthesis is no call (#NAME?), though callParts reads one.
const ADJACENT_CALL = /^[A-Z][A-Z0-9.]*\(/i;

/** The call `text` is written as, name and parenthesis adjacent; null for any other text. */
export function adjacentCallParts(text: string): { name: string; args: string[] } | null {
  const written = stripOuterParens(text.trim());
  return ADJACENT_CALL.test(written) ? callParts(written) : null;
}

type AnswerPlaces = (args: readonly string[]) => readonly string[];

const afterFirst: AnswerPlaces = (args) => args.slice(1);
// An IF written without its third argument answers FALSE where the condition fails.
const bothBranches: AnswerPlaces = (args) => (args.length === 3 ? args.slice(1) : [""]);
const oddPlaces: AnswerPlaces = (args) => args.filter((_, at) => at % 2 === 1);
const switchAnswers: AnswerPlaces = (args) => args.slice(1).filter((_, at, rest) => at % 2 === 1 || at === rest.length - 1);

const ANSWER_PLACES: Readonly<Record<string, AnswerPlaces>> = {
  IF: bothBranches,
  CHOOSE: afterFirst,
  IFS: oddPlaces,
  SWITCH: switchAnswers,
};

/** The texts the IF, CHOOSE, IFS or SWITCH `text` is written as may answer, its deciders left out; null for any other
 *  text. An IF without its third argument answers one empty text, so no answer test holds for it. */
export function choiceAnswerTexts(text: string): readonly string[] | null {
  const call = adjacentCallParts(text);
  const places = call === null ? undefined : ANSWER_PLACES[call.name];
  return call === null || places === undefined ? null : places(call.args);
}

/** Whether `text` answers only references written in it: a sole reference, or an IF, CHOOSE, IFS or SWITCH whose every
 *  answer does. A decider may be anything; an answer that is any other call (a catcher included), a LET, a value or
 *  empty is not. */
export function answersWrittenReference(text: string): boolean {
  const written = stripOuterParens(text.trim());
  if (isSoleReference(written)) return true;
  const answers = choiceAnswerTexts(written);
  return answers !== null && answers.length > 0 && answers.every(answersWrittenReference);
}
