// Whether a text answers only values written in it: a literal, or a choice each of whose answers does. Stated as what
// is permitted: a reference, a call, an array, an empty answer or any other text is turned away.

import { loneWrittenError } from "./errorLiterals";
import { stripOuterParens } from "./outerParens";
import { isLoneLiteral } from "./stringLiterals";
import { choiceAnswerTexts } from "./writtenReferenceChoice";

const NUMBER_OR_LOGICAL = /^(?:[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:E[-+]?\d+)?|TRUE|FALSE)$/i;

/** Whether `text` is one number, logical, string or error literal and nothing else. */
const isValueLiteral = (text: string): boolean => NUMBER_OR_LOGICAL.test(text) || isLoneLiteral(text) || loneWrittenError(text) !== undefined;

/** Whether `text` answers only values written in it: a literal, or an IF, CHOOSE, IFS or SWITCH whose every answer does.
 *  A decider may be anything, as its value is never the answer; its error is, and that is no reference either. */
export function answersWrittenValue(text: string): boolean {
  const written = stripOuterParens(text.trim()).trim();
  if (isValueLiteral(written)) return true;
  const answers = choiceAnswerTexts(written);
  return answers !== null && answers.length > 0 && answers.every(answersWrittenValue);
}
