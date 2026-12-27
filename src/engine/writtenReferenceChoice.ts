// Whether a text answers only references written in it: a sole reference, or a choice each of whose answers does.

import { stripOuterParens } from "./outerParens";
import { isSoleReference } from "./spillCandidate";
import { callParts } from "./unionCalls";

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
  IFERROR: (args) => args.slice(0, 1),
  IFNA: (args) => args.slice(0, 1),
};

/** Whether `text` answers only references written in it: a sole reference, or an IF, CHOOSE, IFS or SWITCH whose every
 *  answer does, or a catcher whose first argument does. A decider may be anything; an answer that is any other call, a
 *  LET, a value or empty is not. */
export function answersWrittenReference(text: string): boolean {
  const written = stripOuterParens(text.trim());
  if (isSoleReference(written)) return true;
  const call = callParts(written);
  const places = call === null ? undefined : ANSWER_PLACES[call.name];
  if (call === null || places === undefined) return false;
  const answers = places(call.args);
  return answers.length > 0 && answers.every(answersWrittenReference);
}
